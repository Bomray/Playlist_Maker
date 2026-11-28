import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Play } from "@/core/stats";
import { importPlays } from "@/lib/db/history";
import { findImages, type ImageRequest } from "@/lib/db/images";
import { findMissing } from "@/lib/db/images-missing";
import { createTestDb } from "@/lib/db/test-db";
import { upsertUser } from "@/lib/db/users";
import type { Clock } from "@/lib/rate-limit";
import { fillMissing } from "./images-on-demand";

let db: Awaited<ReturnType<typeof createTestDb>>;

function fakeClock(): Clock {
  let t = 0;
  return { now: () => t, sleep: async (ms) => void (t += ms) };
}

const play = (n: number, id: string, artist: string, album: string): Play => ({
  endedAt: Date.UTC(2025, 0, 1) + n * 60_000,
  msPlayed: 200_000,
  kind: "music",
  title: id,
  artist,
  album,
  uri: `spotify:track:${id}`,
  skipped: null,
  offlineTs: 0,
});

const img = (name: string, w = 640) => ({ url: `https://i.scdn.co/image/${name}`, width: w });

beforeEach(async () => {
  db = await createTestDb();
  const { id } = await upsertUser(db, {
    spotifyUserId: "u",
    displayName: null,
    tokens: { accessTokenEnc: "a", refreshTokenEnc: "r", expiresAt: new Date(), scope: "" },
  });
  await importPlays(
    db,
    id,
    [play(1, "lie", "NF", "Perception"), play(2, "pleut", "Nekfeu", "Cyborg")],
    "import",
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await db.close();
});

function stubSpotify() {
  const fetchMock = vi.fn<(url: string) => Promise<Response>>(async (url) => {
    const u = new URL(url);
    const path = u.pathname.replace("/v1", "");
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (path === "/tracks/lie")
      return json({ artists: [{ id: "nf", name: "NF" }], album: { images: [img("perception")] } });
    if (path === "/tracks/pleut")
      return json({ artists: [{ id: "nek", name: "Nekfeu" }], album: { images: [img("cyborg")] } });
    if (path === "/search" && u.searchParams.get("q") === "Nekfeu")
      return json({ artists: { items: [{ id: "nek", name: "Nekfeu", images: [img("nekfeu")] }] } });
    // Recherche sans résultat exact : on passe par un morceau de l'artiste.
    if (path === "/search")
      return json({ artists: { items: [{ id: "x", name: "NF Tribute", images: [] }] } });
    if (path === "/artists/nf") return json({ images: [img("nf", 1000), img("nf-640")] });
    return json({ error: { status: 404 } }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const request: ImageRequest = {
  tracks: [{ key: "spotify:track:lie", artist: "NF", title: "lie" }],
  artists: ["Nekfeu", "NF"],
  albums: [{ key: "Nekfeu\u0000Cyborg", artist: "Nekfeu", album: "Cyborg" }],
};

describe("images à la demande", () => {
  it("cherche tout ce qui manque à l'écran, puis plus rien", async () => {
    stubSpotify();
    const missing = await findMissing(db, request, await findImages(db, request), 20);
    expect(missing.tracks.map((t) => t.spotifyId).sort()).toEqual(["lie", "pleut"]);
    expect(missing.artists).toEqual([
      { name: "Nekfeu", spotifyId: null },
      { name: "NF", spotifyId: null },
    ]);

    const res = await fillMissing(
      { db, getToken: async () => "tok", clock: fakeClock() },
      missing,
      10_000,
    );
    expect(res.rateLimited).toBe(false);

    const found = await findImages(db, request);
    expect(found.tracks["spotify:track:lie"]).toBe("https://i.scdn.co/image/perception");
    expect(found.albums["Nekfeu\u0000Cyborg"]).toBe("https://i.scdn.co/image/cyborg");
    // Nekfeu par la recherche (nom identique), NF via son morceau puis /artists/{id}.
    expect(found.artists).toEqual({
      Nekfeu: "https://i.scdn.co/image/nekfeu",
      NF: "https://i.scdn.co/image/nf-640",
    });
    expect(await findMissing(db, request, found, 20)).toEqual({ tracks: [], artists: [] });
  });

  it("s'arrête sur un 429", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 429, headers: { "retry-after": "30" } })),
    );
    const missing = await findMissing(db, request, await findImages(db, request), 20);
    const res = await fillMissing(
      { db, getToken: async () => "tok", clock: fakeClock() },
      missing,
      10_000,
    );
    expect(res).toEqual({ done: 0, rateLimited: true });
  });
});
