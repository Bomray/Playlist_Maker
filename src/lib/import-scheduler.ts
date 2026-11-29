// Enchaînement des passages d'un import en tâche de fond. Une fonction Vercel dure 300 s au
// plus : chaque passage travaille 4 min puis relance le suivant par une requête à l'appli
// (protégée par CRON_SECRET). En dernier recours, la tâche horaire reprend les imports
// abandonnés.
import "server-only";
import { getDb } from "./db";
import { serverEnv } from "./env";
import { jobOwner } from "./db/import-jobs";
import { PASS_BUDGET_MS, runImportJob } from "./import-runner";
import { triggerMetadata } from "./metadata-scheduler";
import { spotifyAppUrl } from "@/providers/spotify/session";

export async function continueImport(jobId: string): Promise<void> {
  const db = getDb();
  const secret = serverEnv().CRON_SECRET;
  let outcome = await runImportJob(db, jobId, PASS_BUDGET_MS);
  // Sans secret (développement) : pas de relance possible, on va jusqu'au bout d'un trait.
  while (!secret && outcome === "paused") outcome = await runImportJob(db, jobId, PASS_BUDGET_MS);
  if (outcome === "done") {
    // Import fini : featurings et pochettes de ses titres, aussitôt.
    const owner = await jobOwner(db, jobId);
    if (owner) await triggerMetadata(owner);
    return;
  }
  if (outcome !== "paused" || !secret) return;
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
