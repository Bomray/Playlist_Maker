// Historique d'écoute en base : import par lots, lecture paginée, suppression.
import { z } from "zod";
import type { Play } from "@/core/stats";
import type { Db } from "./types";

export type PlaySource = "import" | "api";

/**
 * Identifiant stable d'un morceau : son URI, ou type + artiste + titre sans URI.
 * Séparateur « \u001f » (séparateur d'unité) : PostgreSQL refuse le caractère nul dans un texte.
 */
export function trackKey(p: Pick<Play, "uri" | "kind" | "artist" | "title">): string {
  return p.uri ?? `${p.kind}:${p.artist}\u001f${p.title}`;
}

/**
 * Enregistre un lot d'écoutes en une seule requête : morceaux créés au besoin (une fois
 * chacun), écoutes déjà présentes ignorées. Renvoie le nombre d'écoutes réellement ajoutées.
 * `unnest` transforme les tableaux en lignes : une requête par lot au lieu d'une par écoute.
 */
export async function importPlays(
  db: Db,
  userId: string,
  plays: readonly Play[],
  source: PlaySource,
): Promise<number> {
  if (plays.length === 0) return 0;
  const rows = await db.query(
    `WITH input AS (
       SELECT * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
                            $8::timestamptz[], $9::int[], $10::bool[], $12::bigint[], $13::text[])
         AS t(track_key, uri, title, artist, album, kind, ended_at, ms_played, skipped, offline_ts, artists_json)
     ),
     upserted AS (
       INSERT INTO tracks (track_key, uri, title, artist, album, kind, artists, artists_at)
       SELECT DISTINCT ON (track_key) track_key, uri, title, artist, album, kind,
         -- Liste des artistes envoyée en JSON (un tableau de tableaux ne passe pas par unnest).
         CASE WHEN artists_json IS NULL THEN NULL
              ELSE ARRAY(SELECT jsonb_array_elements_text(artists_json::jsonb)) END,
         CASE WHEN artists_json IS NULL THEN NULL ELSE now() END
       FROM input
       -- DO UPDATE pour que RETURNING donne aussi les morceaux existants (album et artistes
       -- complétés s'ils manquaient).
       ON CONFLICT (track_key) DO UPDATE SET album = COALESCE(tracks.album, EXCLUDED.album),
         artists = COALESCE(EXCLUDED.artists, tracks.artists),
         artists_at = CASE WHEN EXCLUDED.artists IS NULL THEN tracks.artists_at ELSE now() END
       RETURNING id, track_key
     ),
     inserted AS (
       INSERT INTO plays (user_id, track_id, ended_at, ms_played, source, skipped, offline_ts)
       SELECT $1, u.id, i.ended_at, i.ms_played, $11, i.skipped, i.offline_ts
       FROM input i JOIN upserted u USING (track_key)
       -- Écoute sans URI (export « données du compte ») déjà présente avec son URI
       -- (historique étendu) : même titre, même artiste, à 2 minutes près.
       WHERE NOT (i.uri IS NULL AND i.kind = 'music' AND EXISTS (
         SELECT 1 FROM plays p JOIN tracks t ON t.id = p.track_id
         WHERE p.user_id = $1 AND t.uri IS NOT NULL AND t.artist = i.artist AND t.title = i.title
           AND p.ended_at BETWEEN i.ended_at - interval '2 minutes' AND i.ended_at + interval '2 minutes'
       ))
       ON CONFLICT DO NOTHING
       RETURNING 1
     )
     SELECT count(*)::int AS inserted FROM inserted`,
    [
      userId,
      plays.map(trackKey),
      plays.map((p) => p.uri),
      plays.map((p) => p.title),
      plays.map((p) => p.artist),
      plays.map((p) => p.album),
      plays.map((p) => p.kind),
      plays.map((p) => new Date(p.endedAt).toISOString()),
      plays.map((p) => p.msPlayed),
      plays.map((p) => p.skipped),
      source,
      plays.map((p) => p.offlineTs),
      plays.map((p) => (p.artists?.length ? JSON.stringify(p.artists) : null)),
    ],
  );
  const inserted = z.object({ inserted: z.number() }).parse(rows[0]).inserted;
  // Dans l'autre sens : un historique étendu importé après les « données du compte »
  // remplace leurs écoutes sans URI sur la même période.
  const times = plays.map((p) => p.endedAt);
  await removeAccountDuplicates(db, userId, Math.min(...times), Math.max(...times));
  return inserted;
}

/**
 * Supprime les écoutes sans URI (export « données du compte ») qui doublonnent une écoute
 * avec URI (historique étendu) : même titre, même artiste, à 2 minutes près. Bornes en ms.
 */
export async function removeAccountDuplicates(
  db: Db,
  userId: string | null,
  from: number,
  to: number,
): Promise<number> {
  const rows = await db.query(
    `WITH d AS (
       DELETE FROM plays a USING tracks ta
       WHERE a.track_id = ta.id AND ta.uri IS NULL AND ta.kind = 'music'
         AND ($1::uuid IS NULL OR a.user_id = $1)
         AND a.ended_at BETWEEN $2::timestamptz - interval '2 minutes' AND $3::timestamptz + interval '2 minutes'
         AND EXISTS (
           SELECT 1 FROM plays b JOIN tracks tb ON tb.id = b.track_id
           WHERE b.user_id = a.user_id AND tb.uri IS NOT NULL
             AND tb.artist = ta.artist AND tb.title = ta.title
             AND b.ended_at BETWEEN a.ended_at - interval '2 minutes' AND a.ended_at + interval '2 minutes'
         )
       RETURNING 1
     )
     SELECT count(*)::int AS deleted FROM d`,
    [userId, new Date(from).toISOString(), new Date(to).toISOString()],
  );
  return z.object({ deleted: z.number() }).parse(rows[0]).deleted;
}

/**
 * Règle « l'export fait foi » (décision 0002) : sur la période couverte par l'export importé,
 * les écoutes enregistrées automatiquement (`api`, durée estimée) sont ignorées à la lecture,
 * sans être supprimées. `coverage` = première et dernière écoute importée de l'utilisateur.
 */
const COVERAGE = `coverage AS (
  SELECT min(ended_at) AS from_ts, max(ended_at) AS to_ts FROM plays WHERE user_id = $1 AND source = 'import'
)`;
const VISIBLE = `NOT (source = 'api' AND coverage.from_ts IS NOT NULL
  AND ended_at BETWEEN coverage.from_ts AND coverage.to_ts)`;

export interface HistorySummary {
  plays: number;
  first: number | null;
  last: number | null;
}

const toMs = (v: unknown) => (v === null ? null : new Date(v as string | Date).getTime());

export async function historySummary(db: Db, userId: string): Promise<HistorySummary> {
  const rows = await db.query(
    `WITH ${COVERAGE} SELECT count(*)::int AS plays, min(ended_at) AS first, max(ended_at) AS last
     FROM plays, coverage WHERE user_id = $1 AND ${VISIBLE}`,
    [userId],
  );
  const row = z.object({ plays: z.number(), first: z.unknown(), last: z.unknown() }).parse(rows[0]);
  return { plays: row.plays, first: toMs(row.first), last: toMs(row.last) };
}

/** Morceau écouté par l'utilisateur : [id, titre, artiste, album, uri, type, tous les artistes]. */
export type TrackRow = [
  number,
  string,
  string,
  string | null,
  string | null,
  "music" | "podcast",
  string[] | null,
];
/** Écoute compacte : [id du morceau, fin (ms UTC), durée écoutée (ms), passée, horodatage hors ligne]. */
export type PlayRow = [number, number, number, boolean | null, number];

const TrackDbRow = z.object({
  id: z.union([z.number(), z.string()]).transform(Number),
  title: z.string(),
  artist: z.string(),
  album: z.string().nullable(),
  uri: z.string().nullable(),
  kind: z.enum(["music", "podcast"]),
  artists: z.array(z.string()).nullable(),
});

export async function userTracks(db: Db, userId: string): Promise<TrackRow[]> {
  const rows = await db.query(
    // Morceaux distincts de l'utilisateur d'abord (un parcours de ses écoutes), puis leurs
    // détails : plus rapide qu'un EXISTS testé pour chaque morceau de la table partagée.
    `SELECT t.id, t.title, t.artist, t.album, t.uri, t.kind, t.artists
     FROM (SELECT DISTINCT track_id FROM plays WHERE user_id = $1) u
     JOIN tracks t ON t.id = u.track_id`,
    [userId],
  );
  return rows.map((r) => {
    const t = TrackDbRow.parse(r);
    return [t.id, t.title, t.artist, t.album, t.uri, t.kind, t.artists];
  });
}

const PlayDbRow = z.object({
  track_id: z.union([z.number(), z.string()]).transform(Number),
  ended_ms: z.union([z.number(), z.string()]).transform(Number),
  ms_played: z.number(),
  skipped: z.boolean().nullable(),
  offline_ts: z.union([z.number(), z.string()]).transform(Number),
});

/** Curseur de pagination : clé complète de la dernière écoute de la page précédente. */
export interface PlaysCursor {
  endedMs: number;
  trackId: number;
  msPlayed: number;
  offlineTs: number;
}

export function cursorAfter(row: PlayRow): PlaysCursor {
  return { trackId: row[0], endedMs: row[1], msPlayed: row[2], offlineTs: row[4] };
}

/**
 * Une page d'écoutes triées par date, après `after` (exclu). Pagination par curseur sur la
 * clé complète : plusieurs écoutes peuvent avoir la même date. L'historique complet
 * (~300 000 lignes) ne tient pas dans une seule réponse HTTP de Neon.
 */
export async function playsPage(
  db: Db,
  userId: string,
  after: PlaysCursor | null,
  limit: number,
): Promise<PlayRow[]> {
  const rows = await db.query(
    `WITH ${COVERAGE}
     SELECT track_id, (extract(epoch FROM ended_at) * 1000)::bigint AS ended_ms, ms_played, skipped, offline_ts
     FROM plays, coverage
     WHERE user_id = $1 AND ${VISIBLE} AND ($2::timestamptz IS NULL OR (ended_at, track_id, ms_played, offline_ts) > ($2::timestamptz, $3::bigint, $5::int, $6::bigint))
     ORDER BY ended_at, track_id, ms_played, offline_ts
     LIMIT $4`,
    [
      userId,
      after ? new Date(after.endedMs).toISOString() : null,
      after?.trackId ?? 0,
      limit,
      after?.msPlayed ?? 0,
      after?.offlineTs ?? 0,
    ],
  );
  return rows.map((r) => {
    const p = PlayDbRow.parse(r);
    return [p.track_id, p.ended_ms, p.ms_played, p.skipped, p.offline_ts];
  });
}

/** Supprime tout l'historique de l'utilisateur ; renvoie le nombre d'écoutes effacées. */
export async function deleteHistory(db: Db, userId: string): Promise<number> {
  const rows = await db.query(
    "WITH d AS (DELETE FROM plays WHERE user_id = $1 RETURNING 1) SELECT count(*)::int AS deleted FROM d",
    [userId],
  );
  return z.object({ deleted: z.number() }).parse(rows[0]).deleted;
}
