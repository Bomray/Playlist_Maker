import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Play } from "@/core/stats";
import { importPlays } from "@/lib/db/history";
import { findImages, type ImageRequest } from "@/lib/db/images";
import { findMissing } from "@/lib/db/images-missing";
import { createTestDb } from "@/lib/db/test-db";
import { upsertUser } from "@/lib/db/users";
import type { Clock } from "@/lib/rate-limit";
import { fillMissing } from "./images-on-demand";
import { album, artist, stubSearch, track } from "./spotify-search-mock";

let db: Awaited<ReturnType<typeof createTestDb>>;

function fakeClock(): Clock {
  let t = Date.UTC(2026, 10, 28, 12);
  return { now: () => t, sleep: async (ms) => void (t += ms) };
}

const play = (
  n: number,
  id: string,
  title: string,
  artistName: string,
  albumName: string,
): Play => ({
  endedAt: Date.UTC(2025, 0, 1) + n * 60_000,
  msPlayed: 200_000,
  kind: "music",
  title,
  artist: artistName,
  album: albumName,
  uri: `spotify:track:${id}`,
  skipped: null,
  offlineTs: 0,
});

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
    [play(1, "lie", "Lie", "NF", "Perception"), play(2, "pleut", "Elle pleut", "Nekfeu", "Cyborg")],
    "import",
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await db.close();
});

const request: ImageRequest = {
  tracks: [{ key: "spotify:track:lie", artist: "NF", title: "Lie" }],
  artists: ["Nekfeu", "NF"],
  albums: [{ key: "Nekfeu\u0000Cyborg", artist: "Nekfeu", album: "Cyborg" }],
};
const deps = () => ({ db, getToken: async () => "tok", clock: fakeClock() });

describe("images à la demande", () => {
  it("cherche ce qui manque à l'écran (titres, albums, artistes), puis plus rien", async () => {
    stubSearch({
      tracks: { "track:Lie artist:NF": [track("lie", "Lie", "NF", "nf", "perception")] },
      albums: { "album:Cyborg artist:Nekfeu": [album("Cyborg", "Nekfeu", "cyborg")] },
      // Homonyme en premier : on garde le résultat qui porte exactement le nom.
      artists: {
        Nekfeu: [artist("x", "Nekfeu & Co", "faux"), artist("nek", "Nekfeu", "nekfeu")],
        NF: [artist("nf", "NF", "nf")],
      },
    });
    const missing = await findMissing(db, request, await findImages(db, request), 20);
    expect(missing.tracks.map((t) => t.uri)).toEqual(["spotify:track:lie"]);
    expect(missing.albums).toEqual([{ artist: "Nekfeu", album: "Cyborg" }]);
    expect(missing.artists.map((a) => a.name)).toEqual(["Nekfeu", "NF"]);

    expect(await fillMissing(deps(), missing, 10_000)).toEqual({ done: 4, blocked: false });

    const found = await findImages(db, request);
    expect(found).toEqual({
      tracks: { "spotify:track:lie": "https://i.scdn.co/image/perception-300" },
      albums: { "Nekfeu\u0000Cyborg": "https://i.scdn.co/image/cyborg" },
      artists: {
        Nekfeu: "https://i.scdn.co/image/nekfeu-640",
        NF: "https://i.scdn.co/image/nf-640",
      },
    });
    expect(await findMissing(db, request, found, 20)).toEqual({
      tracks: [],
      albums: [],
      artists: [],
    });
  });

  it("quota dépassé : s'arrête et ne retente pas", async () => {
    const fetchMock = stubSearch({ limited: 80_000 });
    const missing = await findMissing(db, request, await findImages(db, request), 20);
    expect(await fillMissing(deps(), missing, 10_000)).toMatchObject({ done: 0, blocked: true });
    fetchMock.mockClear();
    expect(await fillMissing(deps(), missing, 10_000)).toEqual({ done: 0, blocked: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
