// Le worker de stats survit aux changements de page dans l'appli (navigation côté client) :
// revenir sur les stats après « Convertir » ne retélécharge pas des centaines de milliers
// d'écoutes. Un rechargement complet de la page repart de zéro.
import type { Period } from "@/core/stats";
import type { WorkerResponse } from "./worker-protocol";

export type LoadedInfo = Omit<Extract<WorkerResponse, { type: "loaded" }>, "type">;

export const workerCache: {
  worker: Worker | null;
  /**
   * Compte pour lequel le worker a chargé ses écoutes (`""` : sans connexion). Un autre
   * compte sur le même navigateur ne doit jamais voir ces écoutes.
   */
  owner: string | null;
  loaded: LoadedInfo | null;
  /** Moment du chargement des écoutes (featurings complétés ensuite : refreshArtists). */
  loadedAt: number;
  period: Period;
} = { worker: null, owner: null, loaded: null, loadedAt: 0, period: { kind: "all" } };

/** Worker réutilisable tel quel pour cette session, ou `null`. */
export function reusableWorker(owner: string): Worker | null {
  const c = workerCache;
  return c.worker && c.loaded && c.owner === owner ? c.worker : null;
}

export function forgetWorker(): void {
  workerCache.worker?.terminate();
  workerCache.worker = null;
  workerCache.loaded = null;
}
