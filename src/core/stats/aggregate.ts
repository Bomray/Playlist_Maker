// Calcul des statistiques d'écoute à partir des lectures (logique pure, sans navigateur).
import { localPartsCache } from "./local-time";
import type { Play } from "./parse";
import { creditsFor } from "./credits";
import { matchesSelection, type Selection } from "./selection";

/** Comme Spotify, une lecture ne compte comme « écoute » qu'à partir de 30 secondes. */
export const MIN_PLAY_MS = 30_000;
export const TOP_LIMIT = 50;

export interface TopEntry {
  key: string;
  label: string;
  /** Artiste (pour un titre ou un album). */
  sublabel: string | null;
  plays: number;
  msPlayed: number;
}

export interface Bucket {
  key: string;
  plays: number;
  msPlayed: number;
}

export interface Stats {
  music: {
    msPlayed: number;
    plays: number;
    /** Lectures de moins de 30 s (titres passés). */
    shortPlays: number;
    distinctTracks: number;
    distinctArtists: number;
    /** Jours (dans le fuseau choisi) avec au moins une écoute. */
    activeDays: number;
  };
  podcasts: { msPlayed: number; episodes: number };
  /** Première et dernière lecture de la période (ms UTC), `null` si aucune. */
  range: { first: number; last: number } | null;
  topTracks: TopEntry[];
  topArtists: TopEntry[];
  topAlbums: TopEntry[];
  byYear: Bucket[];
  /** Clé « 2024-03 ». */
  byMonth: Bucket[];
  /** Clé « 2024-03-14 », seulement les jours avec au moins une lecture. */
  byDay: Bucket[];
  /** Index 0 = lundi … 6 = dimanche. */
  byWeekday: Bucket[];
  /** Index 0 … 23. */
  byHour: Bucket[];
}

export interface StatsOptions {
  /** Bornes incluses, en ms UTC. */
  from?: number;
  to?: number;
  /** Fuseau IANA pour les heures et les jours (ex. « Europe/Paris »). */
  timeZone: string;
  /** Seulement les écoutes d'un artiste, d'un album ou d'un titre (pages de détail). */
  selection?: Selection;
  /** Taille des tops (par écoutes et par temps) ; `Infinity` pour tout garder (tops complets). */
  topLimit?: number;
}

const HOUR_MS = 3_600_000;

// Boucle chaude (une itération par écoute, ~300 000) : on évite les allocations et les
// chaînes recalculées. Une entrée n'est créée qu'à sa première rencontre ; les clés « artiste +
// album » passent par des tables imbriquées plutôt que par une concaténation à chaque écoute.

function entry(map: Map<string, TopEntry>, key: string, label: string, sublabel: string | null) {
  let e = map.get(key);
  if (!e) map.set(key, (e = { key, label, sublabel, plays: 0, msPlayed: 0 }));
  return e;
}

/** Entrée identifiée par deux textes (artiste puis album, ou artiste puis titre). */
function pairEntry(
  map: Map<string, Map<string, TopEntry>>,
  first: string,
  second: string,
  label: string,
): TopEntry {
  let inner = map.get(first);
  if (!inner) map.set(first, (inner = new Map()));
  let e = inner.get(second);
  if (!e)
    inner.set(
      second,
      (e = { key: `${first}\u0000${second}`, label, sublabel: first, plays: 0, msPlayed: 0 }),
    );
  return e;
}

function count(e: { plays: number; msPlayed: number }, ms: number, counted: boolean): void {
  e.msPlayed += ms;
  if (counted) e.plays++;
}

const byPlaysOrder = (a: TopEntry, b: TopEntry) =>
  b.plays - a.plays ||
  b.msPlayed - a.msPlayed ||
  (a.label < b.label ? -1 : a.label > b.label ? 1 : 0);
const byTimeOrder = (a: TopEntry, b: TopEntry) => b.msPlayed - a.msPlayed || b.plays - a.plays;

/**
 * Union des 50 premiers par écoutes et des 50 premiers par temps d'écoute (≤ 100 entrées),
 * triée par écoutes : l'affichage peut ainsi trier par l'un ou l'autre sans en oublier.
 */
function top(all: TopEntry[], limit: number): TopEntry[] {
  const byPlays = all.sort(byPlaysOrder);
  if (limit >= all.length) return byPlays;
  const keep = new Set(byPlays.slice(0, limit));
  for (const e of [...all].sort(byTimeOrder).slice(0, limit)) keep.add(e);
  return byPlays.filter((e) => keep.has(e));
}

const flatten = (map: Map<string, Map<string, TopEntry>>) =>
  [...map.values()].flatMap((inner) => [...inner.values()]);

const emptyBuckets = (size: number): Bucket[] =>
  Array.from({ length: size }, (_, i) => ({ key: String(i), plays: 0, msPlayed: 0 }));

/** Regroupe des jours (« 2024-03-14 ») par préfixe : mois (7 caractères) ou année (4). */
function rollUp(days: readonly Bucket[], length: number): Bucket[] {
  const out: Bucket[] = [];
  for (const d of days) {
    const key = d.key.slice(0, length);
    let last = out.at(-1);
    if (last?.key !== key) out.push((last = { key, plays: 0, msPlayed: 0 }));
    last.plays += d.plays;
    last.msPlayed += d.msPlayed;
  }
  return out;
}

export function computeStats(
  plays: readonly Play[],
  { from, to, timeZone, selection, topLimit = TOP_LIMIT }: StatsOptions,
): Stats {
  const local = localPartsCache(timeZone);
  const tracks = new Map<string, TopEntry>();
  const tracksNoUri = new Map<string, Map<string, TopEntry>>();
  const artists = new Map<string, TopEntry>();
  const albums = new Map<string, Map<string, TopEntry>>();
  const dayBuckets = new Map<string, Bucket>();
  const weekdays = emptyBuckets(7);
  const hours = emptyBuckets(24);
  const stats: Stats["music"] = {
    msPlayed: 0,
    plays: 0,
    shortPlays: 0,
    distinctTracks: 0,
    distinctArtists: 0,
    activeDays: 0,
  };
  const podcasts = { msPlayed: 0, episodes: 0 };
  let first = Infinity;
  let last = -Infinity;

  // Artistes crédités (featurings), mémorisés par morceau pour cet historique.
  const credits = creditsFor(plays);
  for (const p of plays) {
    if ((from !== undefined && p.endedAt < from) || (to !== undefined && p.endedAt > to)) continue;
    if (selection && !matchesSelection(p, selection, credits)) continue;
    if (p.endedAt < first) first = p.endedAt;
    if (p.endedAt > last) last = p.endedAt;
    const ms = p.msPlayed;
    const counted = ms >= MIN_PLAY_MS;

    if (p.kind === "podcast") {
      podcasts.msPlayed += ms;
      if (counted) podcasts.episodes++;
      continue;
    }

    stats.msPlayed += ms;
    if (counted) stats.plays++;
    else stats.shortPlays++;

    // Sans URI (format « compte »), un titre est identifié par artiste + titre.
    count(
      p.uri
        ? entry(tracks, p.uri, p.title, p.artist)
        : pairEntry(tracksNoUri, p.artist, p.title, p.title),
      ms,
      counted,
    );
    // Comme stats.fm : chaque artiste crédité (featurings compris) compte l'écoute entière.
    for (const name of credits(p)) count(entry(artists, name, name, null), ms, counted);
    if (p.album) count(pairEntry(albums, p.artist, p.album, p.album), ms, counted);

    const l = local(p.endedAt);
    let day = dayBuckets.get(l.dayKey);
    if (!day) dayBuckets.set(l.dayKey, (day = { key: l.dayKey, plays: 0, msPlayed: 0 }));
    count(day, ms, counted);
    count(weekdays[l.weekday]!, ms, counted);
    count(hours[l.hour]!, ms, counted);
  }

  const byDay = [...dayBuckets.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  const allTracks = [...tracks.values(), ...flatten(tracksNoUri)];
  stats.distinctTracks = allTracks.length;
  stats.distinctArtists = artists.size;
  stats.activeDays = byDay.filter((d) => d.plays > 0).length;

  return {
    music: stats,
    podcasts,
    range: first === Infinity ? null : { first, last },
    topTracks: top(allTracks, topLimit),
    topArtists: top([...artists.values()], topLimit),
    topAlbums: top(flatten(albums), topLimit),
    byYear: rollUp(byDay, 4),
    byMonth: rollUp(byDay, 7),
    byDay,
    byWeekday: weekdays,
    byHour: hours,
  };
}

/** Durée en minutes, heures et jours (arrondis), pour l'affichage. */
export function splitDuration(ms: number): { minutes: number; hours: number; days: number } {
  return {
    minutes: Math.round(ms / 60_000),
    hours: Math.round(ms / HOUR_MS),
    days: Math.round((ms / (24 * HOUR_MS)) * 10) / 10,
  };
}
