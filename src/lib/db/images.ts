// Images des morceaux, albums et artistes en base : ce qu'il reste à chercher, ce qu'on a
// trouvé, et la lecture pour l'affichage.
import { z } from "zod";
import type { Db } from "./types";

export interface TrackToFill {
  id: number;
  /** URI Spotify (« spotify:track:… ») : permet de reconnaître le bon résultat de recherche. */
  uri: string;
  title: string;
  artist: string;
}

export const TrackRow = z.object({
  id: z.coerce.number(),
  uri: z.string(),
  title: z.string(),
  artist: z.string(),
});

/**
 * Morceaux Spotify pas encore cherchés, les plus écoutés d'abord : avec un gros historique,
 * le remplissage prend du temps, autant commencer par ce qui s'affiche dans les tops.
 */
export async function tracksToFill(db: Db, limit: number): Promise<TrackToFill[]> {
  const rows = await db.query(
    `SELECT t.id, t.uri, t.title, t.artist
     FROM tracks t
     LEFT JOIN plays p ON p.track_id = t.id
     -- Sans image cherchée, ou sans liste d'artistes (morceaux cherchés avant son ajout).
     WHERE (t.images_checked_at IS NULL OR t.artists IS NULL)
       AND t.kind = 'music' AND t.uri LIKE 'spotify:track:%'
     GROUP BY t.id
     ORDER BY count(p.track_id) DESC, t.id
     LIMIT $1`,
    [limit],
  );
  return z.array(TrackRow).parse(rows);
}

/** Résultat de la recherche d'un morceau (`null` partout si rien de sûr n'a été trouvé). */
export async function saveTrackImage(
  db: Db,
  track: TrackToFill,
  found: { imageUrl: string | null; artistSpotifyId: string | null; artists?: string[] },
): Promise<void> {
  await db.query(
    `UPDATE tracks SET image_url = $2, artist_spotify_id = $3, images_checked_at = now(),
       artists = COALESCE($4::text[], artists),
       artists_at = CASE WHEN $4::text[] IS NULL THEN artists_at ELSE now() END
     WHERE id = $1`,
    [track.id, found.imageUrl, found.artistSpotifyId, found.artists ?? null],
  );
  if (found.artistSpotifyId) {
    await db.query(
      `INSERT INTO artists (name, spotify_id) VALUES ($1, $2)
       ON CONFLICT (name) DO UPDATE SET spotify_id = COALESCE(artists.spotify_id, EXCLUDED.spotify_id)`,
      [track.artist, found.artistSpotifyId],
    );
  }
}

export interface ArtistToFill {
  name: string;
  /** Identifiant donné par un morceau, pour reconnaître le bon résultat de recherche. */
  spotifyId: string | null;
}

/** Artistes jamais cherchés, les plus écoutés d'abord. */
export async function artistsToFill(db: Db, limit: number): Promise<ArtistToFill[]> {
  const rows = await db.query(
    `SELECT t.artist AS name, a.spotify_id
     FROM tracks t
     JOIN plays p ON p.track_id = t.id
     LEFT JOIN artists a ON a.name = t.artist
     WHERE t.kind = 'music' AND a.checked_at IS NULL
     GROUP BY t.artist, a.spotify_id
     ORDER BY count(*) DESC, t.artist
     LIMIT $1`,
    [limit],
  );
  return z
    .array(z.object({ name: z.string(), spotify_id: z.string().nullable() }))
    .parse(rows)
    .map((r) => ({ name: r.name, spotifyId: r.spotify_id }));
}

/** Résultat de la recherche d'un artiste (`null` : rien de sûr trouvé, on ne recommence pas). */
export async function saveArtist(
  db: Db,
  name: string,
  found: { spotifyId: string | null; imageUrl: string | null } | null,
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

/** Pochette d'un album, posée sur ses morceaux qui n'en ont pas encore. */
export async function saveAlbumImage(
  db: Db,
  artist: string,
  album: string,
  imageUrl: string | null,
): Promise<void> {
  await db.query(
    `UPDATE tracks SET image_url = COALESCE(image_url, $3),
       images_checked_at = COALESCE(images_checked_at, now())
     WHERE artist = $1 AND album = $2 AND image_url IS NULL`,
    [artist, album, imageUrl],
  );
}

export interface ImageRequest {
  /** `key` : clé du top (URI, ou artiste + titre sans URI). */
  tracks: { key: string; artist: string; title: string }[];
  artists: string[];
  albums: { key: string; artist: string; album: string }[];
}

export interface ImageMap {
  tracks: Record<string, string>;
  artists: Record<string, string>;
  albums: Record<string, string>;
}

const KeyUrl = z.array(z.object({ key: z.string(), image_url: z.string() }));
const NumUrl = z.array(z.object({ n: z.coerce.number(), image_url: z.string() }));

/**
 * Les clés des tops peuvent contenir le caractère nul (séparateur artiste / titre), que
 * PostgreSQL refuse : on envoie les entrées sans leur clé et on les retrouve par leur rang.
 */
function byRank(rows: unknown, keys: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    NumUrl.parse(rows).flatMap((r) => {
      const key = keys[r.n - 1];
      return key === undefined ? [] : [[key, r.image_url]];
    }),
  );
}

/** Adresses des images connues pour les entrées demandées (les autres sont absentes). */
export async function findImages(db: Db, req: ImageRequest): Promise<ImageMap> {
  const [tracks, artists, albums] = await Promise.all([
    req.tracks.length === 0
      ? []
      : db.query(
          `SELECT DISTINCT ON (i.n) i.n, t.image_url
           FROM unnest($1::text[], $2::text[], $3::text[]) WITH ORDINALITY AS i(uri, artist, title, n)
           JOIN tracks t ON t.track_key = i.uri OR (t.artist = i.artist AND t.title = i.title)
           WHERE t.image_url IS NOT NULL
           ORDER BY i.n, (t.track_key = i.uri) DESC`,
          [
            req.tracks.map((t) => (t.key.startsWith("spotify:") ? t.key : "")),
            req.tracks.map((t) => t.artist),
            req.tracks.map((t) => t.title),
          ],
        ),
    req.artists.length === 0
      ? []
      : db.query(
          `SELECT name AS key, image_url FROM artists
           WHERE name = ANY($1::text[]) AND image_url IS NOT NULL`,
          [req.artists],
        ),
    req.albums.length === 0
      ? []
      : db.query(
          `SELECT DISTINCT ON (i.n) i.n, t.image_url
           FROM unnest($1::text[], $2::text[]) WITH ORDINALITY AS i(artist, album, n)
           JOIN tracks t ON t.artist = i.artist AND t.album = i.album
           WHERE t.image_url IS NOT NULL
           ORDER BY i.n`,
          [req.albums.map((a) => a.artist), req.albums.map((a) => a.album)],
        ),
  ]);
  return {
    tracks: byRank(
      tracks,
      req.tracks.map((t) => t.key),
    ),
    artists: Object.fromEntries(KeyUrl.parse(artists).map((r) => [r.key, r.image_url])),
    albums: byRank(
      albums,
      req.albums.map((a) => a.key),
    ),
  };
}
