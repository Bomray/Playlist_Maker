// Remplissage des métadonnées d'un utilisateur (featurings, pochettes) juste après son import,
// en tâche de fond : passages de 4 min qui se relancent, comme les imports (import-scheduler).
import "server-only";
import { fillForUser } from "@/providers/deezer/fill";
import { spotifyAppUrl } from "@/providers/spotify/session";
import { getDb } from "./db";
import { claimMetadata, releaseMetadata } from "./db/metadata-progress";
import { serverEnv } from "./env";
import { PASS_BUDGET_MS } from "./import-runner";

/** Un passage ; `true` s'il reste du travail (budget épuisé). */
async function pass(userId: string): Promise<boolean> {
  const db = getDb();
  if (!(await claimMetadata(db, userId))) return false; // un autre passage s'en occupe
  try {
    const result = await fillForUser({ db }, userId, PASS_BUDGET_MS);
    return !result.finished && !result.blocked && result.done > 0;
  } finally {
    await releaseMetadata(db, userId);
  }
}

/** Lance le remplissage dans une nouvelle invocation (après un import, dont le passage a déjà consommé son temps). */
export async function triggerMetadata(userId: string): Promise<void> {
  const secret = serverEnv().CRON_SECRET;
  if (!secret) return continueMetadata(userId);
  await relaunch(userId, secret);
}

async function relaunch(userId: string, secret: string): Promise<void> {
  const res = await fetch(spotifyAppUrl("/api/stats/metadata/run"), {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ userId }),
  }).catch((e: unknown) => {
    console.error("Relance du remplissage impossible (la tâche horaire complétera)", e);
    return null;
  });
  if (res && !res.ok) console.error(`Relance du remplissage refusée (HTTP ${res.status})`);
}

export async function continueMetadata(userId: string): Promise<void> {
  // Tests de bout en bout : pas d'appels réels à Deezer depuis le serveur de test.
  if (process.env.E2E) return;
  const secret = serverEnv().CRON_SECRET;
  if (!secret) {
    // Sans secret (développement) : pas de relance possible, on va jusqu'au bout d'un trait.
    while (await pass(userId));
    return;
  }
  if (await pass(userId)) await relaunch(userId, secret);
}
