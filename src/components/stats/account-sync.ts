// Côté navigateur (Web Worker) : téléchargement de l'historique enregistré et envoi d'un
// export par lots. `fetch` envoie le cookie de session (même origine).
import type { Play } from "@/core/stats";
import type { PlayRow, TrackRow } from "@/lib/db/history";
import { readNdjson } from "@/lib/ndjson";
import {
  encodePlay,
  IMPORT_BATCH,
  JOB_CHUNK,
  type ImportResponse,
  parseHistoryEvent,
  rowsToPlays,
} from "@/lib/stats-sync";

/** Erreur à montrer telle quelle (message en français, éventuellement « non connecté »). */
export class SyncError extends Error {
  constructor(
    message: string,
    readonly unauthorized = false,
  ) {
    super(message);
  }
}

async function errorFrom(res: Response): Promise<SyncError> {
  const body: unknown = await res.json().catch(() => null);
  const error = (body as { error?: unknown } | null)?.error;
  const message =
    typeof error === "string"
      ? error
      : error &&
          typeof error === "object" &&
          "message" in error &&
          typeof error.message === "string"
        ? error.message
        : `Erreur du serveur (HTTP ${res.status})`;
  return new SyncError(message, res.status === 401);
}

export interface FetchedHistory {
  /** Le serveur confirme que le navigateur a déjà cet historique (rien d'autre reçu). */
  unchanged: boolean;
  plays: number;
  last: number | null;
  tracks: TrackRow[];
  rows: PlayRow[];
}

/**
 * Télécharge l'historique enregistré, sous forme de lignes compactes. `known` : historique
 * déjà gardé dans le navigateur (le serveur répond « inchangé » s'il est identique).
 * `onProgress(reçues, total)` après chaque page.
 */
export async function fetchHistory(
  onProgress: (done: number, total: number) => void,
  fetchImpl: typeof fetch = fetch,
  known?: { plays: number; last: number | null },
): Promise<FetchedHistory> {
  const query = known
    ? `?${new URLSearchParams({ plays: String(known.plays), last: String(known.last ?? "") })}`
    : "";
  const res = await fetchImpl(`/api/stats/history${query}`, { cache: "no-store" });
  if (!res.ok || !res.body) throw await errorFrom(res);

  const out: FetchedHistory = { unchanged: false, plays: 0, last: null, tracks: [], rows: [] };
  let ended = false;
  for await (const event of readNdjson(res.body, parseHistoryEvent)) {
    if (event.type === "summary") {
      out.plays = event.plays;
      out.last = event.last ?? null;
      out.unchanged = event.unchanged ?? false;
    } else if (event.type === "tracks") for (const t of event.tracks) out.tracks.push(t);
    else if (event.type === "plays") {
      for (const r of event.rows) out.rows.push(r);
      onProgress(out.rows.length, out.plays);
    } else if (event.type === "end") ended = true;
    else throw new SyncError(event.error.message, event.error.kind === "unauthorized");
  }
  // Flux coupé avant la fin : des stats partielles seraient fausses.
  if (!ended) throw new SyncError("Téléchargement de l'historique interrompu. Réessaie.");
  return out;
}

/** Lignes compactes → écoutes. */
export function toPlays(tracks: readonly TrackRow[], rows: readonly PlayRow[]): Play[] {
  const plays: Play[] = [];
  rowsToPlays(new Map(tracks.map((t) => [t[0], t])), rows, plays);
  return plays;
}

/** Télécharge tout l'historique enregistré. `onProgress(reçues, total)` après chaque page. */
export async function downloadHistory(
  onProgress: (done: number, total: number) => void,
  fetchImpl: typeof fetch = fetch,
): Promise<Play[]> {
  const h = await fetchHistory(onProgress, fetchImpl);
  return toPlays(h.tracks, h.rows);
}

export interface UploadResult {
  received: number;
  inserted: number;
}

/**
 * Envoie les écoutes par lots de IMPORT_BATCH. `onProgress(envoyées, total, ajoutées)`
 * après chaque lot. Réimporter le même export n'ajoute rien (doublons ignorés en base).
 */
export async function uploadPlays(
  plays: readonly Play[],
  onProgress: (sent: number, total: number, inserted: number) => void,
  fetchImpl: typeof fetch = fetch,
): Promise<UploadResult> {
  let inserted = 0;
  for (let i = 0; i < plays.length; i += IMPORT_BATCH) {
    const batch = plays.slice(i, i + IMPORT_BATCH).map(encodePlay);
    const res = await fetchImpl("/api/stats/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ plays: batch }),
    });
    if (!res.ok) throw await errorFrom(res);
    inserted += ((await res.json()) as ImportResponse).inserted;
    onProgress(Math.min(i + IMPORT_BATCH, plays.length), plays.length, inserted);
  }
  return { received: plays.length, inserted };
}

/** JSON compressé en gzip (CompressionStream : navigateurs récents et Node). */
async function gzipJson(value: unknown): Promise<Uint8Array> {
  const stream = new Blob([JSON.stringify(value)])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Envoie l'export pour un enregistrement en tâche de fond : quelques morceaux compressés
 * (~1 Mo chacun), puis le serveur prend le relais. `onProgress(envoyées, total)` après chaque
 * morceau. Une fois la promesse tenue, la page peut être fermée.
 */
export async function uploadInBackground(
  plays: readonly Play[],
  onProgress: (sent: number, total: number) => void,
  fetchImpl: typeof fetch = fetch,
): Promise<{ jobId: string }> {
  const chunks = Math.max(1, Math.ceil(plays.length / JOB_CHUNK));
  const created = await fetchImpl("/api/stats/import-jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ total: plays.length, chunks }),
  });
  if (!created.ok) throw await errorFrom(created);
  const { id } = (await created.json()) as { id: string };

  for (let n = 0; n < chunks; n++) {
    const part = plays.slice(n * JOB_CHUNK, (n + 1) * JOB_CHUNK);
    const body = await gzipJson(part.map(encodePlay));
    const res = await fetchImpl(`/api/stats/import-jobs/${id}/chunks/${n}`, {
      method: "PUT",
      headers: { "content-type": "application/gzip" },
      body: body as BodyInit,
    });
    if (!res.ok) throw await errorFrom(res);
    onProgress(Math.min((n + 1) * JOB_CHUNK, plays.length), plays.length);
  }

  const started = await fetchImpl(`/api/stats/import-jobs/${id}/start`, { method: "POST" });
  if (!started.ok) throw await errorFrom(started);
  return { jobId: id };
}
