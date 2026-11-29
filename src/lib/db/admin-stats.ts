// Chiffres du back-office (/admin) : utilisateurs, écoutes, métadonnées, tâches de fond, base.
// Requêtes groupées et bornées (48 h pour les séries par heure) : quelques dizaines de ms.
import { z } from "zod";
import type { Db } from "./types";

const ms = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string).getTime());
const n = z.coerce.number();

export interface HourlySeries {
  /** Début de chaque heure (ms), des 48 dernières heures, la plus ancienne d'abord. */
  hours: number[];
  covers: number[];
  artistPhotos: number[];
  featurings: number[];
  collected: number[];
  importedJobs: number[];
}

export interface AdminStats {
  generatedAt: number;
  overview: Record<string, number | null>;
  hourly: HourlySeries;
  users: {
    id: string;
    displayName: string | null;
    avatarUrl: string | null;
    createdAt: number | null;
    collecting: boolean;
    publicProfile: boolean;
    lastCollectedAt: number | null;
    lastCollectError: string | null;
    imported: number;
    collected: number;
    lastPlay: number | null;
  }[];
  jobs: {
    id: string;
    displayName: string | null;
    status: string;
    total: number;
    done: number;
    inserted: number;
    error: string | null;
    createdAt: number | null;
    updatedAt: number | null;
  }[];
  activeRuns: { displayName: string | null; heartbeat: number | null }[];
  blocks: { name: string; until: number | null }[];
  database: { size: number; tables: { name: string; size: number; rows: number }[] };
}

async function overview(db: Db): Promise<Record<string, number | null>> {
  const [row] = await db.query(`SELECT
    (SELECT count(*) FROM users) AS users,
    (SELECT count(*) FROM users WHERE collecting) AS collecting,
    (SELECT count(*) FROM users WHERE public_profile) AS public_profiles,
    (SELECT count(DISTINCT user_id) FROM plays WHERE source = 'import') AS with_import,
    (SELECT count(*) FROM plays) AS plays,
    (SELECT count(*) FROM plays WHERE source = 'import') AS imported,
    (SELECT count(*) FROM plays WHERE source = 'api') AS collected,
    (SELECT coalesce(sum(ms_played), 0) FROM plays) AS ms_played,
    (SELECT count(*) FROM plays WHERE source = 'api' AND ended_at > now() - interval '24 hours') AS collected_24h,
    (SELECT count(*) FROM tracks WHERE kind = 'music') AS tracks,
    (SELECT count(*) FROM tracks WHERE kind = 'podcast') AS episodes,
    (SELECT count(DISTINCT artist) FROM tracks WHERE kind = 'music') AS artists,
    (SELECT count(*) FROM (SELECT DISTINCT artist, album FROM tracks WHERE album IS NOT NULL) a) AS albums,
    (SELECT count(*) FROM tracks WHERE kind = 'music' AND image_url IS NOT NULL) AS tracks_with_cover,
    (SELECT count(*) FROM tracks WHERE kind = 'music' AND images_checked_at IS NOT NULL) AS tracks_checked,
    (SELECT count(*) FROM tracks WHERE kind = 'music' AND cardinality(artists) > 1) AS tracks_with_featurings,
    (SELECT count(*) FROM tracks WHERE kind = 'music' AND artists IS NOT NULL) AS tracks_analyzed,
    (SELECT count(*) FROM artists) AS artist_rows,
    (SELECT count(*) FROM artists WHERE image_url IS NOT NULL) AS artists_with_photo,
    (SELECT count(*) FROM artists WHERE checked_at IS NOT NULL) AS artists_checked,
    (SELECT max(last_collected_at) FROM users) AS last_collect,
    (SELECT count(*) FROM users WHERE collecting AND last_collect_error IS NOT NULL) AS collect_errors,
    (SELECT count(*) FROM import_jobs WHERE status IN ('receiving', 'processing')) AS imports_running`);
  return Object.fromEntries(
    Object.entries(row ?? {}).map(([k, v]) => [
      k,
      k === "last_collect" ? ms(v) : v === null ? null : Number(v),
    ]),
  );
}

/** Comptes par heure sur 48 h pour une colonne de date (requête groupée, puis alignée). */
async function perHour(db: Db, sql: string): Promise<Map<number, number>> {
  const rows = await db.query(sql);
  return new Map(
    z
      .array(z.object({ h: z.unknown(), c: n }))
      .parse(rows)
      .map((r) => [ms(r.h)!, r.c]),
  );
}

async function hourly(db: Db): Promise<HourlySeries> {
  const since = "now() - interval '48 hours'";
  const [covers, photos, feats, collected, jobs, nowRow] = await Promise.all([
    perHour(
      db,
      `SELECT date_trunc('hour', images_checked_at) AS h, count(*) AS c FROM tracks
       WHERE images_checked_at > ${since} AND image_url IS NOT NULL GROUP BY 1`,
    ),
    perHour(
      db,
      `SELECT date_trunc('hour', checked_at) AS h, count(*) AS c FROM artists
       WHERE checked_at > ${since} AND image_url IS NOT NULL GROUP BY 1`,
    ),
    perHour(
      db,
      `SELECT date_trunc('hour', artists_at) AS h, count(*) AS c FROM tracks
       WHERE artists_at > ${since} GROUP BY 1`,
    ),
    perHour(
      db,
      `SELECT date_trunc('hour', ended_at) AS h, count(*) AS c FROM plays
       WHERE source = 'api' AND ended_at > ${since} GROUP BY 1`,
    ),
    perHour(
      db,
      `SELECT date_trunc('hour', updated_at) AS h, sum(done) AS c FROM import_jobs
       WHERE updated_at > ${since} GROUP BY 1`,
    ),
    db.query("SELECT date_trunc('hour', now()) AS h"),
  ]);
  const current = ms(nowRow[0]?.h)!;
  const hours = Array.from({ length: 48 }, (_, i) => current - (47 - i) * 3_600_000);
  const align = (m: Map<number, number>) => hours.map((h) => m.get(h) ?? 0);
  return {
    hours,
    covers: align(covers),
    artistPhotos: align(photos),
    featurings: align(feats),
    collected: align(collected),
    importedJobs: align(jobs),
  };
}

async function users(db: Db): Promise<AdminStats["users"]> {
  const rows = await db.query(`
    SELECT u.id, u.display_name, u.avatar_url, u.created_at, u.collecting, u.public_profile,
      u.last_collected_at, u.last_collect_error,
      count(p.ended_at) FILTER (WHERE p.source = 'import') AS imported,
      count(p.ended_at) FILTER (WHERE p.source = 'api') AS collected,
      max(p.ended_at) AS last_play
    FROM users u LEFT JOIN plays p ON p.user_id = u.id
    GROUP BY u.id ORDER BY u.created_at`);
  return rows.map((r) => ({
    id: String(r.id),
    displayName: (r.display_name as string | null) ?? null,
    avatarUrl: (r.avatar_url as string | null) ?? null,
    createdAt: ms(r.created_at),
    collecting: Boolean(r.collecting),
    publicProfile: Boolean(r.public_profile),
    lastCollectedAt: ms(r.last_collected_at),
    lastCollectError: (r.last_collect_error as string | null) ?? null,
    imported: Number(r.imported),
    collected: Number(r.collected),
    lastPlay: ms(r.last_play),
  }));
}

async function jobs(db: Db): Promise<AdminStats["jobs"]> {
  const rows = await db.query(`
    SELECT j.id, u.display_name, j.status, j.total, j.done, j.inserted, j.error, j.created_at, j.updated_at
    FROM import_jobs j JOIN users u ON u.id = j.user_id
    ORDER BY j.created_at DESC LIMIT 15`);
  return rows.map((r) => ({
    id: String(r.id),
    displayName: (r.display_name as string | null) ?? null,
    status: String(r.status),
    total: Number(r.total),
    done: Number(r.done),
    inserted: Number(r.inserted),
    error: (r.error as string | null) ?? null,
    createdAt: ms(r.created_at),
    updatedAt: ms(r.updated_at),
  }));
}

async function database(db: Db): Promise<AdminStats["database"]> {
  const [size, tables] = await Promise.all([
    db.query("SELECT pg_database_size(current_database()) AS s"),
    db.query(`SELECT relname AS name, pg_total_relation_size(relid) AS size, n_live_tup AS rows
              FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC`),
  ]);
  return {
    size: Number(size[0]?.s ?? 0),
    tables: tables.map((t) => ({
      name: String(t.name),
      size: Number(t.size),
      rows: Number(t.rows),
    })),
  };
}

export async function adminStats(db: Db): Promise<AdminStats> {
  const [o, h, u, j, runs, blocks, d] = await Promise.all([
    overview(db),
    hourly(db),
    users(db),
    jobs(db),
    db.query(`SELECT u.display_name, r.heartbeat FROM metadata_runs r JOIN users u ON u.id = r.user_id
              WHERE r.heartbeat > now() - interval '2 minutes'`),
    db.query("SELECT name, until FROM api_blocks WHERE until > now() ORDER BY until DESC"),
    database(db),
  ]);
  return {
    generatedAt: Date.now(),
    overview: o,
    hourly: h,
    users: u,
    jobs: j,
    activeRuns: runs.map((r) => ({
      displayName: (r.display_name as string | null) ?? null,
      heartbeat: ms(r.heartbeat),
    })),
    blocks: blocks.map((b) => ({ name: String(b.name), until: ms(b.until) })),
    database: d,
  };
}
