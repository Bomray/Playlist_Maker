// Remplissage à la demande : les images qui manquent parmi ce que la page affiche sont
// cherchées tout de suite, en parallèle, pendant quelques secondes. La tâche horaire reste
// utile pour tout le reste (les titres qu'on n'a pas encore affichés).
import { z } from "zod";
import { normalizeSearch } from "@/core/stats";
import { ProviderError } from "@/core/errors";
import { saveArtistImage, saveTrackImage, type TrackToFill } from "@/lib/db/images";
import { type MissingImages, saveArtistSearch, trackOfArtist } from "@/lib/db/images-missing";
import type { Db } from "@/lib/db/types";
import { fetchJson } from "@/lib/http";
import { type Clock, createRateLimiter, systemClock } from "@/lib/rate-limit";
import { SPOTIFY_API } from "./api";
import { ArtistSchema, isMissing, matchArtist, pickImage, TrackSchema } from "./images";

const SearchArtistsSchema = z.object({
  artists: z.object({
    items: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        images: z.array(ArtistSchema.shape.images.element),
      }),
    ),
  }),
});

/** Requêtes en parallèle : bien plus rapide qu'une à une, sans dépasser le débit mesuré. */
const PARALLEL = 4;

export interface OnDemandDeps {
  db: Db;
  getToken(): Promise<string>;
  clock?: Clock;
}

export async function fillMissing(
  deps: OnDemandDeps,
  missing: MissingImages,
  budgetMs: number,
): Promise<{ done: number; rateLimited: boolean }> {
  const clock = deps.clock ?? systemClock;
  const deadline = clock.now() + budgetMs;
  const limiter = createRateLimiter({ limit: 8, windowMs: 1_000, clock });
  let rateLimited = false;
  let done = 0;

  const get = async <T>(path: string, schema: z.ZodType<T>): Promise<T> => {
    await limiter.acquire();
    return fetchJson(`${SPOTIFY_API}${path}`, schema, {
      provider: "spotify",
      headers: { Authorization: `Bearer ${await deps.getToken()}` },
      cache: "no-store",
    });
  };

  const track = async (t: TrackToFill) => {
    try {
      const res = await get(`/tracks/${encodeURIComponent(t.spotifyId)}`, TrackSchema);
      const artistSpotifyId = matchArtist(res.artists, t.artist);
      await saveTrackImage(deps.db, t, {
        imageUrl: pickImage(res.album.images, 300),
        artistSpotifyId,
      });
      return artistSpotifyId;
    } catch (e) {
      if (!isMissing(e)) throw e;
      await saveTrackImage(deps.db, t, { imageUrl: null, artistSpotifyId: null });
      return null;
    }
  };

  const artistById = async (name: string, id: string) => {
    try {
      const a = await get(`/artists/${encodeURIComponent(id)}`, ArtistSchema);
      await saveArtistSearch(deps.db, name, { spotifyId: id, imageUrl: pickImage(a.images, 600) });
    } catch (e) {
      if (!isMissing(e)) throw e;
      await saveArtistImage(deps.db, name, null);
    }
  };

  /**
   * Photo d'un artiste : par son identifiant s'il est connu ; sinon par la recherche Spotify
   * (une requête, image comprise) si un résultat porte exactement ce nom ; sinon via un de
   * ses morceaux, qui donne l'identifiant exact.
   */
  const artist = async ({ name, spotifyId }: MissingImages["artists"][number]) => {
    if (spotifyId) return artistById(name, spotifyId);
    const params = new URLSearchParams({ q: name, type: "artist", limit: "5" });
    const res = await get(`/search?${params}`, SearchArtistsSchema);
    const wanted = normalizeSearch(name);
    const same = res.artists.items.find((a) => normalizeSearch(a.name) === wanted);
    if (same) {
      await saveArtistSearch(deps.db, name, {
        spotifyId: same.id,
        imageUrl: pickImage(same.images, 600),
      });
      return;
    }
    const t = await trackOfArtist(deps.db, name);
    const id = t ? await track(t) : null;
    if (id) await artistById(name, id);
    else await saveArtistSearch(deps.db, name, null);
  };

  // Titres et artistes en alternance : les deux apparaissent vite à l'écran.
  const jobs: (() => Promise<unknown>)[] = [];
  for (let i = 0; i < Math.max(missing.tracks.length, missing.artists.length); i++) {
    const t = missing.tracks[i];
    const a = missing.artists[i];
    if (t) jobs.push(() => track(t));
    if (a) jobs.push(() => artist(a));
  }

  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      if (rateLimited || clock.now() >= deadline) return;
      try {
        await job();
        done++;
      } catch (e) {
        if (e instanceof ProviderError && e.kind === "rate_limited") rateLimited = true;
        else if (e instanceof ProviderError) console.warn("Images à la demande :", e.message);
        else throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return { done, rateLimited };
}
