// Web Worker : lit l'export (ou télécharge l'historique enregistré) et calcule les stats hors
// du fil principal, pour que la page reste fluide (~300 000 lectures pour un gros historique).
// Les lectures restent en mémoire ici : changer de période ne relit rien.
import { z } from "zod";
import {
  computeStats,
  historyOfDay,
  historyTree,
  type Play,
  rankAndSearch,
  type Stats,
} from "@/core/stats";
import { downloadHistory, SyncError, uploadInBackground, uploadPlays } from "./account-sync";
import { ExportReadError, readExport } from "./read-export";
import type { DataSource, WorkerRequest, WorkerResponse } from "./worker-protocol";

let plays: Play[] = [];
// Tops complets de la dernière période demandée : faire défiler ou chercher ne recalcule rien.
let fullTops: { key: string; stats: Stats } | null = null;

function tops(msg: Extract<WorkerRequest, { type: "tops" }>): WorkerResponse {
  const key = JSON.stringify([msg.from, msg.to, msg.timeZone]);
  if (fullTops?.key !== key) {
    fullTops = { key, stats: computeStats(plays, { ...msg, topLimit: Infinity }) };
  }
  const found = rankAndSearch(fullTops.stats[msg.kind], msg.metric, msg.query);
  return {
    type: "tops",
    requestId: msg.requestId,
    entries: found.slice(msg.offset, msg.offset + msg.limit),
    total: found.length,
  };
}

function reply(message: WorkerResponse): void {
  postMessage(message);
}

function loaded(source: DataSource, historyFiles: number, skippedEntries: number): void {
  const years = [...new Set(plays.map((p) => new Date(p.endedAt).getFullYear()))].sort(
    (a, b) => a - b,
  );
  reply({ type: "loaded", source, plays: plays.length, historyFiles, skippedEntries, years });
}

async function loadFiles(files: File[]): Promise<void> {
  const inputs = await Promise.all(
    files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })),
  );
  const result = readExport(inputs, (done, total) => reply({ type: "progress", done, total }));
  plays = result.plays;
  fullTops = null;
  loaded("file", result.historyFiles, result.skippedEntries);
}

async function loadAccount(): Promise<void> {
  plays = await downloadHistory((done, total) => reply({ type: "progress", done, total }));
  fullTops = null;
  if (plays.length === 0) reply({ type: "accountEmpty" });
  else loaded("account", 0, 0);
}

async function upload(): Promise<void> {
  // Navigateur trop ancien pour compresser (pas de CompressionStream) : ancien envoi par lots,
  // page ouverte jusqu'au bout. Sinon : quelques morceaux, puis le serveur prend le relais.
  if (typeof CompressionStream === "undefined") {
    const result = await uploadPlays(plays, (sent, total, inserted) =>
      reply({ type: "uploadProgress", sent, total, inserted }),
    );
    reply({ type: "uploaded", ...result });
    return;
  }
  const { jobId } = await uploadInBackground(plays, (sent, total) =>
    reply({ type: "uploadProgress", sent, total, inserted: 0 }),
  );
  reply({ type: "queued", jobId });
}

/**
 * Featurings complétés depuis `since` : posés sur les écoutes chargées, sans retélécharger
 * l'historique. Les stats sont ensuite recalculées par la page.
 */
async function refreshArtists(requestId: number, since: number): Promise<WorkerResponse> {
  const res = await fetch(`/api/stats/track-artists?since=${since}`, { cache: "no-store" });
  if (!res.ok) return { type: "artistsRefreshed", requestId, updated: 0, now: since };
  const body = TrackArtistsSchema.parse(await res.json());
  const byTrack = new Map(body.rows);
  let updated = 0;
  for (const p of plays) {
    const artists = p.trackId === undefined ? undefined : byTrack.get(p.trackId);
    if (artists) {
      p.artists = artists;
      updated++;
    }
  }
  if (updated > 0) fullTops = null;
  return { type: "artistsRefreshed", requestId, updated, now: body.now };
}

const TrackArtistsSchema = z.object({
  rows: z.array(z.tuple([z.number(), z.array(z.string())])),
  now: z.number(),
});

function errorMessage(e: unknown, during: "load" | "upload"): WorkerResponse {
  if (e instanceof ExportReadError || e instanceof SyncError) {
    return {
      type: "error",
      message: e.message,
      during,
      unauthorized: e instanceof SyncError && e.unauthorized,
    };
  }
  console.error("Erreur dans le worker de stats", e);
  const message =
    during === "upload"
      ? "L'enregistrement a été interrompu (connexion perdue ?). Réessaie : les écoutes déjà envoyées ne seront pas dupliquées."
      : "Erreur inattendue pendant la lecture des écoutes.";
  return { type: "error", message, during, unauthorized: false };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  const during = msg.type === "upload" ? "upload" : "load";
  try {
    if (msg.type === "load") await loadFiles(msg.files);
    else if (msg.type === "loadAccount") await loadAccount();
    else if (msg.type === "upload") await upload();
    else if (msg.type === "tops") reply(tops(msg));
    else if (msg.type === "refreshArtists") reply(await refreshArtists(msg.requestId, msg.since));
    else if (msg.type === "historyTree")
      reply({ type: "historyTree", requestId: msg.requestId, years: historyTree(plays, msg) });
    else if (msg.type === "historyDay")
      reply({
        type: "historyDay",
        requestId: msg.requestId,
        plays: historyOfDay(plays, msg.day, msg.timeZone),
      });
    else reply({ type: "stats", target: msg.target, stats: computeStats(plays, msg) });
  } catch (e) {
    reply(errorMessage(e, during));
  }
};
