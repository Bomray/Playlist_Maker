// Historique du compte gardé dans le navigateur (IndexedDB, dans le Web Worker) : au
// rechargement de la page, on ne retélécharge pas des centaines de milliers d'écoutes si le
// serveur confirme que rien n'a changé (même nombre d'écoutes, même dernière écoute).
// Les colonnes numériques sont rangées en tableaux typés : rapides à enregistrer et compacts.
import type { PlayRow, TrackRow } from "@/lib/db/history";

export interface CachedHistory {
  userId: string;
  plays: number;
  last: number | null;
  /** Moment de l'enregistrement : featurings complétés ensuite demandés au serveur. */
  savedAt: number;
  tracks: TrackRow[];
  trackIds: Float64Array;
  endedAt: Float64Array;
  msPlayed: Float64Array;
  /** 1 passée, 0 non, -1 inconnu. */
  skipped: Int8Array;
  offlineTs: Float64Array;
}

const DB_NAME = "wavl";
const STORE = "history";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/** Historique gardé pour ce compte, ou `null` (absent, autre compte, stockage indisponible). */
export async function loadCachedHistory(userId: string): Promise<CachedHistory | null> {
  try {
    const value = (await withStore("readonly", (s) => s.get("account"))) as
      CachedHistory | undefined;
    return value?.userId === userId ? value : null;
  } catch (e) {
    // Navigation privée, stockage plein ou bloqué : on retéléchargera, simplement.
    console.warn("Cache de l'historique indisponible", e);
    return null;
  }
}

export async function saveCachedHistory(value: CachedHistory): Promise<void> {
  try {
    await withStore("readwrite", (s) => s.put(value, "account"));
  } catch (e) {
    console.warn("Historique non gardé dans le navigateur", e);
  }
}

export async function clearCachedHistory(): Promise<void> {
  try {
    await withStore("readwrite", (s) => s.delete("account"));
  } catch (e) {
    console.warn("Cache de l'historique non vidé", e);
  }
}

/** Lignes reçues du serveur → colonnes compactes. */
export function packRows(rows: readonly PlayRow[]) {
  const n = rows.length;
  const packed = {
    trackIds: new Float64Array(n),
    endedAt: new Float64Array(n),
    msPlayed: new Float64Array(n),
    skipped: new Int8Array(n),
    offlineTs: new Float64Array(n),
  };
  rows.forEach(([trackId, ended, ms, skipped, offline], i) => {
    packed.trackIds[i] = trackId;
    packed.endedAt[i] = ended;
    packed.msPlayed[i] = ms;
    packed.skipped[i] = skipped === null ? -1 : skipped ? 1 : 0;
    packed.offlineTs[i] = offline;
  });
  return packed;
}

/** Colonnes compactes → lignes, comme reçues du serveur. */
export function unpackRows(c: CachedHistory): PlayRow[] {
  return Array.from(c.endedAt, (ended, i) => [
    c.trackIds[i]!,
    ended,
    c.msPlayed[i]!,
    c.skipped[i] === -1 ? null : c.skipped[i] === 1,
    c.offlineTs[i]!,
  ]);
}
