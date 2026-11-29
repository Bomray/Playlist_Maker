// Traitement d'un import en tâche de fond : les morceaux reçus sont décompressés et
// enregistrés par lots, jusqu'à épuisement du budget de temps ; la suite est faite par un
// nouveau passage (relance par le serveur lui-même, sinon par la tâche horaire).
import "server-only";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import type { Play } from "@/core/stats";
import { importPlays } from "./db/history";
import { claimJob, finishJob, nextChunk, recordProgress, releaseJob } from "./db/import-jobs";
import type { Db } from "./db/types";
import { decodePlay, IMPORT_BATCH, JOB_CHUNK, WirePlaySchema } from "./stats-sync";

/** Durée d'un passage en tâche de fond : marge sous la limite de 300 s d'une fonction Vercel. */
export const PASS_BUDGET_MS = 240_000;

const ChunkSchema = z.array(WirePlaySchema).min(1).max(JOB_CHUNK);

/** Morceau reçu (gzip en base64) → écoutes. Lève si le contenu est invalide. */
export function decodeChunk(data: string): Play[] {
  const json: unknown = JSON.parse(gunzipSync(Buffer.from(data, "base64")).toString("utf8"));
  return ChunkSchema.parse(json).map(decodePlay);
}

export type RunOutcome = "done" | "failed" | "paused" | "busy";

/**
 * Enregistre l'import `jobId` pendant `budgetMs` au plus. « paused » : il en reste, un
 * nouveau passage doit continuer ; « busy » : un autre passage s'en occupe déjà.
 */
export async function runImportJob(
  db: Db,
  jobId: string,
  budgetMs: number,
  now: () => number = Date.now,
): Promise<RunOutcome> {
  const userId = await claimJob(db, jobId);
  if (!userId) return "busy";
  const deadline = now() + budgetMs;
  try {
    for (;;) {
      const chunk = await nextChunk(db, jobId);
      if (!chunk) {
        await finishJob(db, jobId, null);
        return "done";
      }
      const plays = decodeChunk(chunk.data);
      for (let i = chunk.offsetDone; i < plays.length; i += IMPORT_BATCH) {
        if (now() >= deadline) {
          await releaseJob(db, jobId);
          return "paused";
        }
        const batch = plays.slice(i, i + IMPORT_BATCH);
        const inserted = await importPlays(db, userId, batch, "import");
        const end = i + batch.length;
        await recordProgress(db, jobId, {
          n: chunk.n,
          offsetDone: end >= plays.length ? -1 : end,
          done: batch.length,
          inserted,
        });
      }
    }
  } catch (e) {
    // Contenu invalide ou erreur de base : l'import s'arrête avec un message ; les écoutes
    // déjà enregistrées restent (réessayer ne crée pas de doublons).
    console.error("Import en tâche de fond interrompu", e);
    await finishJob(
      db,
      jobId,
      "L'enregistrement a échoué. Réessaie : les écoutes déjà enregistrées ne seront pas dupliquées.",
    );
    return "failed";
  }
}
