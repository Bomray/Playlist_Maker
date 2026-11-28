// Images manquantes parmi les entrées affichées : ce qu'il faut chercher tout de suite chez
// Spotify (remplissage à la demande), sans attendre la tâche horaire.
import { z } from "zod";
import {
  type ArtistToFill,
  type ImageMap,
  type ImageRequest,
  type TrackToFill,
  TrackRow,
} from "./images";
import type { Db } from "./types";

export interface MissingImages {
  tracks: TrackToFill[];
  albums: { artist: string; album: string }[];
  artists: ArtistToFill[];
}

/**
 * Entrées sans image et pas encore cherchées, dans l'ordre de la demande (ce qui est en haut
 * de l'écran d'abord), `limit` au plus par liste.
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
          `SELECT DISTINCT ON (i.n) t.id, t.uri, t.title, t.artist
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
          `SELECT i.artist, i.album
           FROM unnest($1::text[], $2::text[]) WITH ORDINALITY AS i(artist, album, n)
           WHERE EXISTS (SELECT 1 FROM tracks t WHERE t.artist = i.artist AND t.album = i.album
                         AND t.images_checked_at IS NULL)
           ORDER BY i.n`,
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

  return {
    tracks: z.array(TrackRow).parse(trackRows),
    albums: z.array(z.object({ artist: z.string(), album: z.string() })).parse(albumRows),
    artists: z
      .array(z.object({ name: z.string(), spotify_id: z.string().nullable() }))
      .parse(artistRows)
      .map((r) => ({ name: r.name, spotifyId: r.spotify_id })),
  };
}
