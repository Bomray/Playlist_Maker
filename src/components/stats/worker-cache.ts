// Le worker de stats survit aux changements de page dans l'appli (navigation côté client) :
// revenir sur les stats après « Convertir » ne retélécharge pas des centaines de milliers
// d'écoutes. Un rechargement complet de la page repart de zéro.
import type { Period } from "@/core/stats";
import type { WorkerResponse } from "./worker-protocol";

export type LoadedInfo = Omit<Extract<WorkerResponse, { type: "loaded" }>, "type">;

export const workerCache: {
  worker: Worker | null;
  /** Session pour laquelle le worker a chargé ses écoutes (une déconnexion le rend caduc). */
  loggedIn: boolean | null;
  loaded: LoadedInfo | null;
  period: Period;
} = { worker: null, loggedIn: null, loaded: null, period: { kind: "all" } };

/** Worker réutilisable tel quel pour cette session, ou `null`. */
export function reusableWorker(loggedIn: boolean): Worker | null {
  const c = workerCache;
  return c.worker && c.loaded && c.loggedIn === loggedIn ? c.worker : null;
}

export function forgetWorker(): void {
  workerCache.worker?.terminate();
  workerCache.worker = null;
  workerCache.loaded = null;
}
