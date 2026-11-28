// Deux exports Spotify peuvent décrire les mêmes écoutes :
// - « historique étendu » (Streaming_History_Audio_*.json) : tout, à la seconde, avec l'URI ;
// - « données du compte » (StreamingHistory_music_*.json) : la dernière année, à la minute,
//   sans URI. Rien ne permet de les rapprocher ligne à ligne de façon sûre.
// Règle : l'historique étendu fait foi sur la période qu'il couvre ; les données du compte ne
// servent qu'au-delà (écoutes plus récentes que le dernier export étendu).
import type { Play } from "./parse";

/** Fichier de l'historique étendu (sinon : données du compte). */
export function isExtendedFileName(path: string): boolean {
  return /^Streaming_History_(Audio|Video)_/i.test(path.split("/").pop() ?? "");
}

export function mergeExports(extended: readonly Play[], account: readonly Play[]): Play[] {
  if (extended.length === 0) return [...account];
  let first = Infinity;
  let last = -Infinity;
  for (const p of extended) {
    if (p.endedAt < first) first = p.endedAt;
    if (p.endedAt > last) last = p.endedAt;
  }
  // `endTime` des données du compte est tronqué à la minute : marge d'une minute.
  const merged = [...extended];
  for (const p of account)
    if (p.endedAt < first - 60_000 || p.endedAt > last + 60_000) merged.push(p);
  return merged;
}
