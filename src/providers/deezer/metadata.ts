// Métadonnées par l'API publique Deezer (sans clé, ~10 requêtes/s, pas de quota journalier) :
// tous les artistes d'un morceau (featurings), pochettes et photos d'artistes. Remplace la
// recherche Spotify, dont le quota journalier du Development Mode est vite épuisé.
import { z } from "zod";
import { ProviderError } from "@/core/errors";
import { normalizeSearch } from "@/core/stats";
import type { ArtistToFill, TrackToFill } from "@/lib/db/images";
import { createDeezerClient, type DeezerClient } from "./client";

const Img = z.string().nullish();
const SearchTracks = z.object({
  data: z.array(
    z.object({
      id: z.number(),
      title: z.string(),
      title_short: z.string().nullish(),
      artist: z.object({ name: z.string() }),
      album: z.object({ cover_big: Img, cover_medium: Img }).nullish(),
    }),
  ),
});
const TrackDetail = z.object({
  contributors: z.array(z.object({ name: z.string() })).nullish(),
  artist: z.object({ name: z.string() }).nullish(),
});
const SearchArtists = z.object({
  data: z.array(z.object({ name: z.string(), picture_big: Img, picture_medium: Img })),
});
const SearchAlbums = z.object({
  data: z.array(
    z.object({ title: z.string(), artist: z.object({ name: z.string() }), cover_big: Img }),
  ),
});

/** Deezer renvoie une image générique (« /images/artist//… ») quand il n'y en a pas. */
export function realImage(url: string | null | undefined): string | null {
  return url && !/\/images\/(artist|cover)\/\//.test(url) ? url : null;
}

/**
 * Titre de base pour comparer d'une plateforme à l'autre : sans les mentions entre
 * parenthèses ou crochets (« (feat. X) », « [Remastered] ») ni ce qui suit « - ».
 */
export function baseTitle(title: string): string {
  return normalizeSearch(title.replace(/[([][^)\]]*[)\]]/g, " ").split(" - ")[0]!);
}

const same = (a: string, b: string) => normalizeSearch(a) === normalizeSearch(b);

export interface TrackMeta {
  imageUrl: string | null;
  artistSpotifyId: null;
  /** Tous les artistes du morceau, principal compris. */
  artists: string[];
}

/** Source de métadonnées : interface commune aux tâches de remplissage (metadata-jobs). */
export interface MetadataSource {
  track(t: TrackToFill): Promise<TrackMeta | null>;
  artist(a: ArtistToFill): Promise<{ spotifyId: null; imageUrl: string | null } | null>;
  album(artist: string, album: string): Promise<string | null>;
}

export function createDeezerMetadata(client: DeezerClient = createDeezerClient()): MetadataSource {
  const search = <T>(path: string, q: string, schema: z.ZodType<T>) =>
    client.get(`${path}?${new URLSearchParams({ q, limit: "10" })}`, schema);

  return {
    /** Même titre de base et même artiste principal ; la fiche donne tous les artistes. */
    async track(t) {
      const wanted = baseTitle(t.title);
      const { data } = await search("/search", `${t.artist} ${wanted}`, SearchTracks);
      const hit = data.find(
        (d) => same(d.artist.name, t.artist) && baseTitle(d.title_short ?? d.title) === wanted,
      );
      if (!hit) return null;
      let artists = [hit.artist.name];
      try {
        const detail = await client.get(`/track/${hit.id}`, TrackDetail);
        if (detail.contributors?.length) artists = detail.contributors.map((c) => c.name);
      } catch (e) {
        // Fiche indisponible : on garde au moins l'artiste principal et la pochette.
        if (!(e instanceof ProviderError) || e.kind === "rate_limited") throw e;
      }
      // Le nom affiché dans les stats (celui de l'export) reste l'artiste principal.
      return {
        imageUrl: realImage(hit.album?.cover_big ?? hit.album?.cover_medium),
        artistSpotifyId: null,
        artists: [t.artist, ...artists.filter((a) => !same(a, t.artist))],
      };
    },

    async artist(a) {
      const { data } = await search("/search/artist", a.name, SearchArtists);
      const hit = data.find((d) => same(d.name, a.name));
      return hit
        ? { spotifyId: null, imageUrl: realImage(hit.picture_big ?? hit.picture_medium) }
        : null;
    },

    async album(artist, album) {
      const { data } = await search("/search/album", `${artist} ${album}`, SearchAlbums);
      const hit = data.find((d) => same(d.title, album) && same(d.artist.name, artist));
      return hit ? realImage(hit.cover_big) : null;
    },
  };
}
