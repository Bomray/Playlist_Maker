// Remplissage des métadonnées (featurings, pochettes) pour un utilisateur : ses morceaux à
// compléter, les plus écoutés d'abord, et l'avancement.
import { z } from "zod";
import { type TrackToFill, TrackRow } from "./images";
import type { Db } from "./types";

/** Morceaux de l'utilisateur sans liste d'artistes, par temps d'écoute décroissant. */
export async function userTracksToFill(
  db: Db,
  userId: string,
  limit: number,
): Promise<TrackToFill[]> {
  const rows = await db.query(
    `SELECT t.id, coalesce(t.uri, '') AS uri, t.title, t.artist
     FROM plays p JOIN tracks t ON t.id = p.track_id
     WHERE p.user_id = $1 AND t.kind = 'music' AND t.artists IS NULL
     GROUP BY t.id
     ORDER BY sum(p.ms_played) DESC, t.id
     LIMIT $2`,
    [userId, limit],
  );
  return z.array(TrackRow).parse(rows);
}

/** Artistes écoutés par l'utilisateur jamais cherchés (photo), les plus écoutés d'abord. */
export async function userArtistsToFill(
  db: Db,
  userId: string,
  limit: number,
): Promise<{ name: string; spotifyId: string | null }[]> {
  const rows = await db.query(
    `SELECT t.artist AS name, a.spotify_id
     FROM plays p JOIN tracks t ON t.id = p.track_id
     LEFT JOIN artists a ON a.name = t.artist
     WHERE p.user_id = $1 AND t.kind = 'music' AND a.checked_at IS NULL
     GROUP BY t.artist, a.spotify_id
     ORDER BY sum(p.ms_played) DESC, t.artist
     LIMIT $2`,
    [userId, limit],
  );
  return z
    .array(z.object({ name: z.string(), spotify_id: z.string().nullable() }))
    .parse(rows)
    .map((r) => ({ name: r.name, spotifyId: r.spotify_id }));
}

export interface MetadataProgress {
  /** Morceaux de musique écoutés par l'utilisateur. */
  total: number;
  /** Dont ceux déjà analysés (liste d'artistes connue, même vide). */
  done: number;
  /** Part du temps d'écoute déjà couverte (0 à 1). */
  timeShare: number;
}

export async function metadataProgress(db: Db, userId: string): Promise<MetadataProgress> {
  const rows = await db.query(
    `SELECT count(*)::int AS total,
       count(*) FILTER (WHERE artists IS NOT NULL)::int AS done,
       coalesce(sum(ms) FILTER (WHERE artists IS NOT NULL), 0)::float8 AS done_ms,
       coalesce(sum(ms), 0)::float8 AS ms
     FROM (SELECT t.artists, sum(p.ms_played) AS ms
           FROM plays p JOIN tracks t ON t.id = p.track_id
           WHERE p.user_id = $1 AND t.kind = 'music' GROUP BY t.id, t.artists) s`,
    [userId],
  );
  const r = z
    .object({ total: z.number(), done: z.number(), done_ms: z.number(), ms: z.number() })
    .parse(rows[0]);
  return { total: r.total, done: r.done, timeShare: r.ms > 0 ? r.done_ms / r.ms : 1 };
}

/** Prend la main sur le remplissage de l'utilisateur si personne ne s'en occupe (2 min). */
export async function claimMetadata(db: Db, userId: string): Promise<boolean> {
  const rows = await db.query(
    `INSERT INTO metadata_runs (user_id, heartbeat) VALUES ($1, now())
     ON CONFLICT (user_id) DO UPDATE SET heartbeat = now()
       WHERE metadata_runs.heartbeat IS NULL OR metadata_runs.heartbeat < now() - interval '2 minutes'
     RETURNING user_id`,
    [userId],
  );
  return rows.length > 0;
}

export async function releaseMetadata(db: Db, userId: string): Promise<void> {
  await db.query("UPDATE metadata_runs SET heartbeat = NULL WHERE user_id = $1", [userId]);
}

/** Un passage est-il en cours pour l'utilisateur ? */
export async function metadataRunning(db: Db, userId: string): Promise<boolean> {
  const rows = await db.query(
    `SELECT 1 FROM metadata_runs WHERE user_id = $1 AND heartbeat > now() - interval '2 minutes'`,
    [userId],
  );
  return rows.length > 0;
}

/**
 * Artistes des morceaux de l'utilisateur complétés après `since` (ms) : la page met ses
 * stats à jour sans retélécharger l'historique. Renvoie aussi l'heure du serveur.
 */
export async function trackArtistsSince(
  db: Db,
  userId: string,
  since: number,
): Promise<{ rows: [number, string[]][]; now: number }> {
  // Heure relevée avant la lecture : un morceau complété pendant la requête sera repris la
  // prochaine fois plutôt qu'oublié.
  const nowRows = await db.query("SELECT (extract(epoch FROM now()) * 1000)::bigint AS now_ms");
  const rows = await db.query(
    `SELECT t.id, t.artists
     FROM tracks t
     WHERE t.artists_at > $2::timestamptz AND t.artists IS NOT NULL
       AND EXISTS (SELECT 1 FROM plays p WHERE p.user_id = $1 AND p.track_id = t.id)`,
    [userId, new Date(since).toISOString()],
  );
  const parsed = z
    .array(z.object({ id: z.coerce.number(), artists: z.array(z.string()) }))
    .parse(rows);
  return {
    rows: parsed.map((r) => [r.id, r.artists]),
    now: z.coerce.number().parse(nowRows[0]?.now_ms),
  };
}
