// Enchaînement des passages d'un import en tâche de fond. Une fonction Vercel dure 300 s au
// plus : chaque passage travaille 4 min puis relance le suivant par une requête à l'appli
// (protégée par CRON_SECRET). En dernier recours, la tâche horaire reprend les imports
// abandonnés.
import "server-only";
import { getDb } from "./db";
import { serverEnv } from "./env";
import { runImportJob } from "./import-runner";
import { spotifyAppUrl } from "@/providers/spotify/session";

/** Marge sous la limite de 300 s pour enregistrer l'avancement et relancer. */
export const PASS_BUDGET_MS = 240_000;

export async function continueImport(jobId: string): Promise<void> {
  const db = getDb();
  const secret = serverEnv().CRON_SECRET;
  if (!secret) {
    // Sans secret (développement) : pas de relance possible, on va jusqu'au bout d'un trait.
    while ((await runImportJob(db, jobId, PASS_BUDGET_MS)) === "paused");
    return;
  }
  if ((await runImportJob(db, jobId, PASS_BUDGET_MS)) !== "paused") return;
  const res = await fetch(spotifyAppUrl("/api/stats/import-jobs/run"), {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ id: jobId }),
  }).catch((e: unknown) => {
    console.error("Relance de l'import impossible (la tâche horaire reprendra)", e);
    return null;
  });
  if (res && !res.ok) console.error(`Relance de l'import refusée (HTTP ${res.status})`);
}
