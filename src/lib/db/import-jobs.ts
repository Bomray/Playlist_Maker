// Imports en tâche de fond (migration 0007) : création, réception des morceaux, suivi.
import { z } from "zod";
import type { Db } from "./types";

export type ImportStatus = "receiving" | "processing" | "done" | "failed";

export interface ImportJob {
  id: string;
  status: ImportStatus;
  chunks: number;
  total: number;
  done: number;
  inserted: number;
  error: string | null;
}

const JobRow = z.object({
  id: z.string(),
  status: z.enum(["receiving", "processing", "done", "failed"]),
  chunks: z.coerce.number(),
  total: z.coerce.number(),
  done: z.coerce.number(),
  inserted: z.coerce.number(),
  error: z.string().nullable(),
});
const COLUMNS = "id, status, chunks, total, done, inserted, error";
const one = (rows: unknown[]) => (rows[0] ? JobRow.parse(rows[0]) : null);

/** Nouvel import ; un import précédent pas terminé est abandonné (le nouveau le remplace). */
export async function createJob(
  db: Db,
  userId: string,
  { chunks, total }: { chunks: number; total: number },
): Promise<ImportJob> {
  await db.query(
    `UPDATE import_jobs SET status = 'failed', error = 'Remplacé par un nouvel import', updated_at = now()
     WHERE user_id = $1 AND status IN ('receiving', 'processing')`,
    [userId],
  );
  await db.query(
    `DELETE FROM import_job_chunks WHERE job_id IN
       (SELECT id FROM import_jobs WHERE user_id = $1 AND status = 'failed')`,
    [userId],
  );
  const rows = await db.query(
    `INSERT INTO import_jobs (user_id, status, chunks, total) VALUES ($1, 'receiving', $2, $3)
     RETURNING ${COLUMNS}`,
    [userId, chunks, total],
  );
  return one(rows)!;
}

/** Enregistre un morceau d'un import en réception ; `false` si l'import n'est pas le sien. */
export async function saveChunk(
  db: Db,
  userId: string,
  jobId: string,
  n: number,
  data: string,
): Promise<boolean> {
  const rows = await db.query(
    `INSERT INTO import_job_chunks (job_id, n, data)
     SELECT id, $3, $4 FROM import_jobs
     WHERE id = $1 AND user_id = $2 AND status = 'receiving' AND $3 < chunks
     ON CONFLICT (job_id, n) DO UPDATE SET data = EXCLUDED.data, offset_done = 0
     RETURNING n`,
    [jobId, userId, n, data],
  );
  return rows.length > 0;
}

/** Passe en traitement si tous les morceaux sont arrivés ; `false` sinon. */
export async function startJob(db: Db, userId: string, jobId: string): Promise<boolean> {
  const rows = await db.query(
    `UPDATE import_jobs j SET status = 'processing', updated_at = now()
     WHERE id = $1 AND user_id = $2 AND status = 'receiving'
       AND (SELECT count(*) FROM import_job_chunks c WHERE c.job_id = j.id) = j.chunks
     RETURNING id`,
    [jobId, userId],
  );
  return rows.length > 0;
}

/** Dernier import de l'utilisateur (pour afficher sa progression), ou `null`. */
export async function currentJob(db: Db, userId: string): Promise<ImportJob | null> {
  return one(
    await db.query(
      `SELECT ${COLUMNS} FROM import_jobs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId],
    ),
  );
}

/**
 * Prend la main sur un import en traitement, si personne d'autre ne s'en occupe (pas de signe
 * de vie depuis 2 min). Renvoie l'utilisateur concerné, ou `null`.
 */
export async function claimJob(db: Db, jobId: string): Promise<string | null> {
  const rows = await db.query(
    `UPDATE import_jobs SET heartbeat = now()
     WHERE id = $1 AND status = 'processing'
       AND (heartbeat IS NULL OR heartbeat < now() - interval '2 minutes')
     RETURNING user_id`,
    [jobId],
  );
  return z.array(z.object({ user_id: z.string() })).parse(rows)[0]?.user_id ?? null;
}

/** Imports en traitement abandonnés (serveur arrêté en route) : à reprendre. */
export async function staleJobs(db: Db): Promise<string[]> {
  const rows = await db.query(
    `SELECT id FROM import_jobs WHERE status = 'processing'
       AND (heartbeat IS NULL OR heartbeat < now() - interval '5 minutes')
     ORDER BY created_at`,
  );
  return z
    .array(z.object({ id: z.string() }))
    .parse(rows)
    .map((r) => r.id);
}

export interface PendingChunk {
  n: number;
  data: string;
  offsetDone: number;
}

/** Prochain morceau pas encore entièrement enregistré, ou `null` s'il n'en reste plus. */
export async function nextChunk(db: Db, jobId: string): Promise<PendingChunk | null> {
  const rows = await db.query(
    `SELECT n, data, offset_done FROM import_job_chunks
     WHERE job_id = $1 AND offset_done >= 0 ORDER BY n LIMIT 1`,
    [jobId],
  );
  const r = z
    .array(z.object({ n: z.coerce.number(), data: z.string(), offset_done: z.coerce.number() }))
    .parse(rows)[0];
  return r ? { n: r.n, data: r.data, offsetDone: r.offset_done } : null;
}

/**
 * Avance d'un lot : position dans le morceau (`-1` : morceau terminé), compteurs de l'import,
 * signe de vie.
 */
export async function recordProgress(
  db: Db,
  jobId: string,
  {
    n,
    offsetDone,
    done,
    inserted,
  }: { n: number; offsetDone: number; done: number; inserted: number },
): Promise<void> {
  await db.query("UPDATE import_job_chunks SET offset_done = $3 WHERE job_id = $1 AND n = $2", [
    jobId,
    n,
    offsetDone,
  ]);
  await db.query(
    `UPDATE import_jobs SET done = done + $2, inserted = inserted + $3, heartbeat = now(), updated_at = now()
     WHERE id = $1`,
    [jobId, done, inserted],
  );
}

/** Fin de l'import (réussi ou non) : les écoutes envoyées sont supprimées. */
export async function finishJob(db: Db, jobId: string, error: string | null): Promise<void> {
  await db.query(
    `UPDATE import_jobs SET status = $2, error = $3, heartbeat = NULL, updated_at = now() WHERE id = $1`,
    [jobId, error ? "failed" : "done", error],
  );
  await db.query("DELETE FROM import_job_chunks WHERE job_id = $1", [jobId]);
}

/** Utilisateur à qui appartient l'import. */
export async function jobOwner(db: Db, jobId: string): Promise<string | null> {
  const rows = await db.query("SELECT user_id FROM import_jobs WHERE id = $1", [jobId]);
  return z.array(z.object({ user_id: z.string() })).parse(rows)[0]?.user_id ?? null;
}

/** Libère l'import (tranche finie, pas l'import) : un autre passage peut le reprendre aussitôt. */
export async function releaseJob(db: Db, jobId: string): Promise<void> {
  await db.query("UPDATE import_jobs SET heartbeat = NULL WHERE id = $1", [jobId]);
}
