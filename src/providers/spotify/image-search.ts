// Images par la recherche Spotify. En Development Mode, les routes de catalogue (`/tracks/{id}`,
// `/artists/{id}`, `/albums/{id}`) ont un quota journalier : une fois dépassé, 429
// « QUOTA_EXCEEDED » pendant ~22 h (constaté le 28/11/2026). La recherche n'est pas concernée
// et renvoie déjà les images : on n'utilise plus qu'elle.
import { z } from "zod";
import { ProviderError } from "@/core/errors";
import { normalizeSearch } from "@/core/stats";
import { blockApi, blockedUntil } from "@/lib/db/api-blocks";
import type { ArtistToFill, TrackToFill } from "@/lib/db/images";
import type { Db } from "@/lib/db/types";
import { fetchJson } from "@/lib/http";
import { type Clock, createRateLimiter, systemClock } from "@/lib/rate-limit";
import { SPOTIFY_API } from "./api";

const ImageSchema = z.object({ url: z.string(), width: z.number().nullish() });
type Image = z.infer<typeof ImageSchema>;
const ArtistRef = z.object({ id: z.string().nullish(), name: z.string() });

const TracksSchema = z.object({
  tracks: z.object({
    items: z.array(
      z.object({
        uri: z.string(),
        name: z.string(),
        artists: z.array(ArtistRef),
        album: z.object({ images: z.array(ImageSchema) }),
      }),
    ),
  }),
});
const ArtistsSchema = z.object({
  artists: z.object({
    items: z.array(z.object({ id: z.string(), name: z.string(), images: z.array(ImageSchema) })),
  }),
});
const AlbumsSchema = z.object({
  albums: z.object({
    items: z.array(
      z.object({ name: z.string(), artists: z.array(ArtistRef), images: z.array(ImageSchema) }),
    ),
  }),
});

/** Nom du blocage en base : au-delà d'une minute d'attente, on n'insiste plus jusqu'à la date. */
export const SEARCH_BLOCK = "spotify-search";
const LONG_WAIT_S = 60;

/** La plus petite image d'au moins `min` px de large (sinon la plus grande). */
export function pickImage(images: Image[], min: number): string | null {
  const sized = [...images].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (sized.find((i) => (i.width ?? 0) >= min) ?? sized.at(-1))?.url ?? null;
}

const same = (a: string, b: string) => normalizeSearch(a) === normalizeSearch(b);

/** L'artiste du morceau qui porte le nom affiché dans les stats, sinon le premier. */
export function matchArtist(artists: z.infer<typeof ArtistRef>[], name: string): string | null {
  return (artists.find((a) => same(a.name, name)) ?? artists[0])?.id ?? null;
}

export class SearchBlockedError extends Error {}

export interface ImageSearchDeps {
  db: Db;
  getToken(): Promise<string>;
  clock?: Clock;
}

/** Client de recherche : débit limité, blocage long mémorisé en base et respecté. */
export function createImageSearch(deps: ImageSearchDeps, perSecond: number) {
  const clock = deps.clock ?? systemClock;
  const limiter = createRateLimiter({ limit: perSecond, windowMs: 1_000, clock });

  async function search<T>(params: Record<string, string>, schema: z.ZodType<T>): Promise<T> {
    await limiter.acquire();
    try {
      return await fetchJson(`${SPOTIFY_API}/search?${new URLSearchParams(params)}`, schema, {
        provider: "spotify",
        headers: { Authorization: `Bearer ${await deps.getToken()}` },
        cache: "no-store",
      });
    } catch (e) {
      if (e instanceof ProviderError && e.kind === "rate_limited") {
        const wait = e.retryAfterSeconds ?? LONG_WAIT_S;
        if (wait >= LONG_WAIT_S) await blockApi(deps.db, SEARCH_BLOCK, clock.now() + wait * 1000);
        throw new SearchBlockedError(`Recherche Spotify limitée (${wait} s)`);
      }
      throw e;
    }
  }

  return {
    /** La recherche est-elle bloquée (quota) ? */
    blocked: () => blockedUntil(deps.db, SEARCH_BLOCK, clock.now()),

    /** Pochette et artiste d'un morceau : le résultat de même URI, sinon même titre et artiste. */
    async track(t: TrackToFill) {
      const q = `track:${t.title} artist:${t.artist}`;
      const { tracks } = await search({ q, type: "track", limit: "10" }, TracksSchema);
      const hit =
        tracks.items.find((i) => i.uri === t.uri) ??
        tracks.items.find(
          (i) => same(i.name, t.title) && i.artists.some((a) => same(a.name, t.artist)),
        );
      return hit
        ? {
            imageUrl: pickImage(hit.album.images, 300),
            artistSpotifyId: matchArtist(hit.artists, t.artist),
            // Tous les artistes du morceau : les featurings comptent aussi pour eux.
            artists: hit.artists.map((a) => a.name),
          }
        : null;
    },

    /** Photo d'un artiste : même identifiant (donné par un morceau), sinon même nom. */
    async artist(a: ArtistToFill) {
      const { artists } = await search({ q: a.name, type: "artist", limit: "10" }, ArtistsSchema);
      const hit =
        (a.spotifyId && artists.items.find((i) => i.id === a.spotifyId)) ||
        artists.items.find((i) => same(i.name, a.name));
      return hit ? { spotifyId: hit.id, imageUrl: pickImage(hit.images, 600) } : null;
    },

    /** Pochette d'un album : même nom et même artiste. */
    async album(artist: string, album: string) {
      const q = `album:${album} artist:${artist}`;
      const { albums } = await search({ q, type: "album", limit: "10" }, AlbumsSchema);
      const hit = albums.items.find(
        (i) => same(i.name, album) && i.artists.some((x) => same(x.name, artist)),
      );
      return hit ? pickImage(hit.images, 300) : null;
    },
  };
}

export type ImageSearch = ReturnType<typeof createImageSearch>;
