// Messages échangés entre la page de stats et son Web Worker.
import type { HistoryYear, Play, RankedEntry, Selection, Stats, TopMetric } from "@/core/stats";

/** « main » : stats de la page ; « detail » : page d'un artiste, d'un album ou d'un titre. */
export type StatsTarget = "main" | "detail";

export type DataSource = "file" | "account";

export type WorkerRequest =
  | HistoryRequest
  | RefreshArtistsRequest
  /** Lire un export déposé (fichiers .zip ou .json). */
  | { type: "load"; files: File[] }
  /** Télécharger l'historique enregistré dans le compte. */
  | { type: "loadAccount"; userId: string }
  /** Enregistrer dans le compte les écoutes actuellement chargées (export déposé). */
  | { type: "upload" }
  | {
      type: "compute";
      target: StatsTarget;
      from?: number;
      to?: number;
      timeZone: string;
      selection?: Selection;
    }
  /** Une page des tops complets, filtrée par la recherche. */
  | {
      type: "tops";
      requestId: number;
      kind: TopKind;
      metric: TopMetric;
      query: string;
      offset: number;
      limit: number;
      from?: number;
      to?: number;
      timeZone: string;
    };

/** Historique : arbre des jours (période courante), puis écoutes d'un jour à la demande. */
/** Featurings complétés en base depuis `since` (ms) : appliqués aux écoutes chargées. */
export type RefreshArtistsRequest = { type: "refreshArtists"; requestId: number; since: number };

export type HistoryRequest =
  | { type: "historyTree"; requestId: number; from?: number; to?: number; timeZone: string }
  | { type: "historyDay"; requestId: number; day: string; timeZone: string };

export type TopKind = "topTracks" | "topArtists" | "topAlbums";

export type WorkerResponse =
  | { type: "progress"; done: number; total: number }
  | {
      type: "loaded";
      source: DataSource;
      plays: number;
      historyFiles: number;
      skippedEntries: number;
      years: number[];
      /** Écoutes connues à cet instant (ms) : featurings complétés depuis à redemander. */
      since: number;
    }
  /** Le compte n'a encore aucun historique enregistré. */
  | { type: "accountEmpty" }
  | { type: "uploadProgress"; sent: number; total: number; inserted: number }
  | { type: "uploaded"; received: number; inserted: number }
  /** Export envoyé : le serveur l'enregistre en tâche de fond (la page peut être fermée). */
  | { type: "queued"; jobId: string }
  | { type: "stats"; target: StatsTarget; stats: Stats }
  | { type: "tops"; requestId: number; entries: RankedEntry[]; total: number }
  | { type: "historyTree"; requestId: number; years: HistoryYear[] }
  | { type: "artistsRefreshed"; requestId: number; updated: number; now: number }
  | { type: "historyDay"; requestId: number; plays: Play[] }
  | { type: "error"; message: string; during: "load" | "upload"; unauthorized: boolean };
