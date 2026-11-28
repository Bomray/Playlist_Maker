import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Play } from "@/core/stats";
import { blockedUntil } from "@/lib/db/api-blocks";
import { importPlays } from "@/lib/db/history";
import { findImages } from "@/lib/db/images";
import { createTestDb } from "@/lib/db/test-db";
import { upsertUser } from "@/lib/db/users";
import type { Clock } from "@/lib/rate-limit";
import { matchArtist, pickImage, SEARCH_BLOCK } from "./image-search";
import { fillImages } from "./images";
import { artist, stubSearch, track } from "./spotify-search-mock";

let db: Awaited<ReturnType<typeof createTestDb>>;

/** Horloge factice : le temps n'avance que quand le code attend. */
function fakeClock(): Clock {
  let t = Date.UTC(2026, 10, 28, 12);
  return { now: () => t, sleep: async (ms) => void (t += ms) };
}

const play = (n: number, id: string, title: string, artistName = "NF"): Play => ({
  endedAt: Date.UTC(2025, 0, 1) + n * 60_000,
  msPlayed: 200_000,
  kind: "music",
  title,
  artist: artistName,
  album: `Album ${title}`,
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
  await importPlays(db, id, [play(1, "lie", "Lie"), play(2, "gone", "Gone")], "import");
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await db.close();
});

const deps = () => ({ db, getToken: async () => "tok", clock: fakeClock() });

describe("choix des images", () => {
  const img = (w: number) => ({ url: `https://i.scdn.co/image/${w}`, width: w });
  it("la plus petite assez grande, sinon la plus grande", () => {
    expect(pickImage([img(640), img(64), img(300)], 300)).toBe("https://i.scdn.co/image/300");
    expect(pickImage([img(64), img(200)], 600)).toBe("https://i.scdn.co/image/200");
    expect(pickImage([], 300)).toBeNull();
  });

  it("l'artiste du même nom (sans accents ni majuscules), sinon le premier", () => {
    const artists = [
      { id: "a", name: "Eminem" },
      { id: "b", name: "Beyoncé" },
    ];
    expect(matchArtist(artists, "beyonce")).toBe("b");
    expect(matchArtist(artists, "Autre")).toBe("a");
  });
});

describe("remplissage horaire par la recherche", () => {
  it("pochettes et photo d'artiste ; titre introuvable noté sans image", async () => {
    const fetchMock = stubSearch({
      tracks: { "track:Lie artist:NF": [track("lie", "Lie", "NF", "nf", "perception")] },
      artists: { NF: [artist("nf", "NF", "nf")] },
    });
    const result = await fillImages(deps(), 60_000);
    expect(result).toMatchObject({ blocked: false, failed: 0 });
    expect(result.tracks + result.artists).toBe(3);
    expect(fetchMock.mock.calls.every(([u]) => u.includes("/v1/search?"))).toBe(true);

    const images = await findImages(db, {
      tracks: [{ key: "spotify:track:lie", artist: "NF", title: "Lie" }],
      artists: ["NF"],
      albums: [],
    });
    expect(images.tracks["spotify:track:lie"]).toBe("https://i.scdn.co/image/perception-300");
    expect(images.artists.NF).toBe("https://i.scdn.co/image/nf-640");

    // Tout a été cherché (y compris « Gone », sans résultat) : plus aucun appel.
    fetchMock.mockClear();
    await fillImages(deps(), 60_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("quota dépassé : blocage mémorisé, plus aucune requête jusqu'à la date", async () => {
    const fetchMock = stubSearch({ limited: 80_000 });
    expect(await fillImages(deps(), 60_000)).toMatchObject({ blocked: true, tracks: 0 });
    expect(await blockedUntil(db, SEARCH_BLOCK, Date.UTC(2026, 10, 28, 12))).not.toBeNull();
    fetchMock.mockClear();
    expect(await fillImages(deps(), 60_000)).toMatchObject({ blocked: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
