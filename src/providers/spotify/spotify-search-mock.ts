// Faux Spotify pour les tests des images : réponses de /search selon le type et la requête.
// À n'importer que depuis des fichiers *.test.ts.
import { vi } from "vitest";

const img = (name: string, w = 640) => ({ url: `https://i.scdn.co/image/${name}`, width: w });

export interface SearchRoutes {
  tracks?: Record<string, unknown[]>;
  artists?: Record<string, unknown[]>;
  albums?: Record<string, unknown[]>;
  /** Réponse 429 avec ce Retry-After (secondes) pour toute requête. */
  limited?: number;
}

export const track = (
  id: string,
  name: string,
  artist: string,
  artistId: string,
  cover: string,
) => ({
  uri: `spotify:track:${id}`,
  name,
  artists: [{ id: artistId, name: artist }],
  album: { images: [img(cover, 640), img(`${cover}-300`, 300)] },
});
export const artist = (id: string, name: string, photo: string) => ({
  id,
  name,
  images: [img(photo, 1000), img(`${photo}-640`, 640)],
});
export const album = (name: string, artistName: string, cover: string) => ({
  name,
  artists: [{ id: "x", name: artistName }],
  images: [img(cover, 300)],
});

/** Remplace fetch ; renvoie le mock pour compter les appels. */
export function stubSearch(routes: SearchRoutes) {
  const fetchMock = vi.fn<(url: string) => Promise<Response>>(async (url) => {
    if (routes.limited !== undefined)
      return new Response("{}", {
        status: 429,
        headers: { "retry-after": String(routes.limited) },
      });
    const u = new URL(url);
    const type = u.searchParams.get("type") as "track" | "artist" | "album";
    const q = u.searchParams.get("q") ?? "";
    const key = `${type}s` as const;
    const items = routes[key]?.[q] ?? [];
    return new Response(JSON.stringify({ [key]: { items } }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
