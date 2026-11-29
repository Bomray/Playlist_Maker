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
import { fetchHistory, SyncError, toPlays, uploadInBackground, uploadPlays } from "./account-sync";
import {
  clearCachedHistory,
  loadCachedHistory,
  packRows,
  saveCachedHistory,
  unpackRows,
} from "./history-cache";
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

/** `since` : écoutes connues à cet instant (featurings complétés ensuite : refreshArtists). */
function loaded(
  source: DataSource,
  historyFiles: number,
  skippedEntries: number,
  since = Date.now(),
): void {
  const years = new Set<number>();
  for (const p of plays) years.add(new Date(p.endedAt).getFullYear());
  reply({
    type: "loaded",
    source,
    plays: plays.length,
    historyFiles,
    skippedEntries,
    years: [...years].sort((a, b) => a - b),
    since,
  });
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

/**
 * Historique du compte : celui gardé dans le navigateur s'il est encore à jour (le serveur le
 * confirme sans rien renvoyer), sinon téléchargé puis gardé pour la prochaine fois.
 */
async function loadAccount(userId: string): Promise<void> {
  const cached = await loadCachedHistory(userId);
  const fetched = await fetchHistory(
    (done, total) => reply({ type: "progress", done, total }),
    fetch,
    cached ? { plays: cached.plays, last: cached.last } : undefined,
  );
  let since = Date.now();
  if (fetched.unchanged && cached) {
    plays = toPlays(cached.tracks, unpackRows(cached));
    since = cached.savedAt;
  } else {
    plays = toPlays(fetched.tracks, fetched.rows);
    if (fetched.plays > 0) {
      void saveCachedHistory({
        userId,
        plays: fetched.plays,
        last: fetched.last,
        savedAt: since,
        tracks: fetched.tracks,
        ...packRows(fetched.rows),
      });
    } else void clearCachedHistory();
  }
  fullTops = null;
  if (plays.length === 0) reply({ type: "accountEmpty" });
  else loaded("account", 0, 0, since);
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
    else if (msg.type === "loadAccount") await loadAccount(msg.userId);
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
