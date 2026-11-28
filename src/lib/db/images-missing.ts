// Images manquantes parmi les entrées affichées : ce qu'il faut chercher tout de suite chez
// Spotify (remplissage à la demande), sans attendre la tâche horaire.
import { z } from "zod";
import type { ImageMap, ImageRequest, TrackToFill } from "./images";
import type { Db } from "./types";

export interface MissingImages {
  /** Morceaux à chercher (pour un titre, ou pour la pochette d'un album). */
  tracks: TrackToFill[];
  /** Artistes sans photo ni recherche faite ; `spotifyId` quand un morceau l'a déjà donné. */
  artists: { name: string; spotifyId: string | null }[];
}

const TrackRow = z.object({ id: z.coerce.number(), uri: z.string(), artist: z.string() });
const toFill = (r: z.infer<typeof TrackRow>): TrackToFill => ({
  id: r.id,
  spotifyId: r.uri.slice("spotify:track:".length),
  artist: r.artist,
});

/**
 * Pour chaque entrée sans image : un morceau Spotify pas encore cherché qui la représente
 * (le titre lui-même, ou un titre de l'album), et les artistes jamais cherchés. Dans l'ordre
 * de la demande (ce qui est en haut de l'écran d'abord), dans la limite de `limit` par liste.
 */
export async function findMissing(
  db: Db,
  req: ImageRequest,
  found: ImageMap,
  limit: number,
): Promise<MissingImages> {
  const tracks = req.tracks.filter((t) => !found.tracks[t.key]).slice(0, limit);
  const albums = req.albums.filter((a) => !found.albums[a.key]).slice(0, limit);
  const artists = req.artists.filter((a) => !found.artists[a]).slice(0, limit);

  const [trackRows, albumRows, artistRows] = await Promise.all([
    tracks.length === 0
      ? []
      : db.query(
          `SELECT DISTINCT ON (i.n) t.id, t.uri, t.artist
           FROM unnest($1::text[], $2::text[], $3::text[]) WITH ORDINALITY AS i(uri, artist, title, n)
           JOIN tracks t ON t.track_key = i.uri OR (t.artist = i.artist AND t.title = i.title)
           WHERE t.images_checked_at IS NULL AND t.uri LIKE 'spotify:track:%'
           ORDER BY i.n, (t.track_key = i.uri) DESC`,
          [
            tracks.map((t) => (t.key.startsWith("spotify:") ? t.key : "")),
            tracks.map((t) => t.artist),
            tracks.map((t) => t.title),
          ],
        ),
    albums.length === 0
      ? []
      : db.query(
          `SELECT DISTINCT ON (i.n) t.id, t.uri, t.artist
           FROM unnest($1::text[], $2::text[]) WITH ORDINALITY AS i(artist, album, n)
           JOIN tracks t ON t.artist = i.artist AND t.album = i.album
           WHERE t.images_checked_at IS NULL AND t.uri LIKE 'spotify:track:%'
           ORDER BY i.n, t.id`,
          [albums.map((a) => a.artist), albums.map((a) => a.album)],
        ),
    artists.length === 0
      ? []
      : db.query(
          `SELECT i.name, a.spotify_id
           FROM unnest($1::text[]) WITH ORDINALITY AS i(name, n)
           LEFT JOIN artists a ON a.name = i.name
           WHERE a.checked_at IS NULL
           ORDER BY i.n`,
          [artists],
        ),
  ]);

  // Un même morceau peut servir à la fois un titre et son album : une seule recherche.
  const unique = new Map<number, TrackToFill>();
  for (const r of z.array(TrackRow).parse([...trackRows, ...albumRows]))
    unique.set(r.id, toFill(r));
  return {
    tracks: [...unique.values()],
    artists: z
      .array(z.object({ name: z.string(), spotify_id: z.string().nullable() }))
      .parse(artistRows)
      .map((r) => ({ name: r.name, spotifyId: r.spotify_id })),
  };
}

/** Résultat de la recherche d'un artiste par son nom (`null` : rien de sûr trouvé). */
export async function saveArtistSearch(
  db: Db,
  name: string,
  found: { spotifyId: string; imageUrl: string | null } | null,
): Promise<void> {
  await db.query(
    `INSERT INTO artists (name, spotify_id, image_url, checked_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (name) DO UPDATE SET
       spotify_id = COALESCE(EXCLUDED.spotify_id, artists.spotify_id),
       image_url = EXCLUDED.image_url,
       checked_at = now()`,
    [name, found?.spotifyId ?? null, found?.imageUrl ?? null],
  );
}

/** Le morceau Spotify le plus écouté d'un artiste (pour retrouver son identifiant). */
export async function trackOfArtist(db: Db, name: string): Promise<TrackToFill | null> {
  const rows = await db.query(
    `SELECT t.id, t.uri, t.artist
     FROM tracks t LEFT JOIN plays p ON p.track_id = t.id
     WHERE t.artist = $1 AND t.uri LIKE 'spotify:track:%'
     GROUP BY t.id
     ORDER BY count(p.track_id) DESC, t.id
     LIMIT 1`,
    [name],
  );
  const row = z.array(TrackRow).parse(rows)[0];
  return row ? toFill(row) : null;
}
