import { describe, expect, it } from "vitest";
import type { z } from "zod";
import type { DeezerClient } from "./client";
import { baseTitle, createDeezerMetadata, realImage } from "./metadata";

/** Faux client : réponses selon le chemin (et la requête de recherche). */
function fakeClient(routes: Record<string, unknown>): DeezerClient {
  return {
    async get<T>(path: string, schema: z.ZodType<T>) {
      const u = new URL(path, "https://api.deezer.com");
      const key = u.searchParams.has("q") ? `${u.pathname}?${u.searchParams.get("q")}` : u.pathname;
      return schema.parse(routes[key] ?? { data: [] });
    },
  };
}

const cover = "https://e-cdns-images.dzcdn.net/images/cover/abc/500x500.jpg";
const t = { id: 1, uri: "spotify:track:x", title: "Elle pleut", artist: "Nekfeu" };

describe("métadonnées Deezer", () => {
  it("titre de base et images génériques", () => {
    expect(baseTitle("Lie (feat. Nekfeu) - Remastered 2020")).toBe("lie");
    expect(realImage("https://e-cdns-images.dzcdn.net/images/artist//500x500.jpg")).toBeNull();
    expect(realImage(cover)).toBe(cover);
  });

  it("tous les artistes d'un morceau, artiste de l'export en premier", async () => {
    const source = createDeezerMetadata(
      fakeClient({
        "/search?Nekfeu elle pleut": {
          data: [
            {
              id: 9,
              title: "Elle pleut (Live)",
              artist: { name: "Autre" },
              album: { cover_big: cover },
            },
            { id: 7, title: "Elle pleut", artist: { name: "Nekfeu" }, album: { cover_big: cover } },
          ],
        },
        "/track/7": { contributors: [{ name: "Nekfeu" }, { name: "Nemir" }] },
      }),
    );
    expect(await source.track(t)).toEqual({
      imageUrl: cover,
      artistSpotifyId: null,
      artists: ["Nekfeu", "Nemir"],
    });
  });

  it("introuvable ou différent : rien plutôt qu'un mauvais morceau", async () => {
    const source = createDeezerMetadata(
      fakeClient({
        "/search?Nekfeu elle pleut": {
          data: [{ id: 9, title: "Autre titre", artist: { name: "Nekfeu" } }],
        },
      }),
    );
    expect(await source.track(t)).toBeNull();
  });

  it("photo d'artiste et pochette d'album : même nom", async () => {
    const source = createDeezerMetadata(
      fakeClient({
        "/search/artist?Bigflo & Oli": {
          data: [
            { name: "Bigflo", picture_big: "https://x/images/artist/a/1.jpg" },
            { name: "Bigflo & Oli", picture_big: "https://x/images/artist/b/2.jpg" },
          ],
        },
        "/search/album?Nekfeu Cyborg": {
          data: [{ title: "Cyborg", artist: { name: "Nekfeu" }, cover_big: cover }],
        },
      }),
    );
    expect(await source.artist({ name: "Bigflo & Oli", spotifyId: null })).toEqual({
      spotifyId: null,
      imageUrl: "https://x/images/artist/b/2.jpg",
    });
    expect(await source.album("Nekfeu", "Cyborg")).toBe(cover);
  });
});
