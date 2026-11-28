// État de l'écran des stats et formes des demandes au worker.
import type { Period, Selection, Stats, TopMetric } from "@/core/stats";
import type { LoadedInfo } from "./worker-cache";
import type { DataSource, TopKind, WorkerResponse } from "./worker-protocol";

export interface TopsQuery {
  kind: TopKind;
  metric: TopMetric;
  query: string;
  offset: number;
  limit: number;
}
export type TopsPage = Extract<WorkerResponse, { type: "tops" }>;

export type UploadState =
  | { status: "idle" }
  | { status: "sending"; sent: number; total: number }
  | { status: "done"; received: number; inserted: number }
  /** Envoyé : le serveur enregistre en tâche de fond (suivi par ImportJobPanel). */
  | { status: "queued"; jobId: string }
  | { status: "error"; message: string };

export type StatsState =
  | {
      phase: "idle";
      error: string | null;
      /** Connecté mais aucun historique enregistré : inviter à déposer puis enregistrer. */
      accountEmpty: boolean;
      /** Message de confirmation (ex. après suppression). */
      notice: string | null;
    }
  | { phase: "loading"; source: DataSource; done: number; total: number | null }
  | {
      phase: "ready";
      source: DataSource;
      plays: number;
      historyFiles: number;
      skippedEntries: number;
      years: number[];
      period: Period;
      stats: Stats | null;
      /** Page de détail ouverte (artiste, album, titre) et ses stats sur la même période. */
      detail: { selection: Selection; stats: Stats | null } | null;
      upload: UploadState;
    };

/** État « prêt » pour des écoutes chargées, stats à calculer. */
export function ready(loaded: LoadedInfo, period: Period): StatsState {
  return {
    phase: "ready",
    ...loaded,
    period,
    stats: null,
    detail: null,
    upload: { status: "idle" },
  };
}

export const IDLE: Extract<StatsState, { phase: "idle" }> = {
  phase: "idle",
  error: null,
  accountEmpty: false,
  notice: null,
};
