// Historique jour par jour : arbre Année (la plus récente d'abord) → Mois (janvier à
// décembre) → Jour (du 1er au dernier), et écoutes
// d'un jour, de la plus récente à la plus ancienne (logique pure).
import { localPartsCache } from "./aggregate";
import type { Play } from "./parse";

export interface HistoryDay {
  /** « 2025-03-14 » (jour local). */
  key: string;
  plays: number;
  msPlayed: number;
}
export interface HistoryMonth {
  /** « 2025-03 ». */
  key: string;
  plays: number;
  msPlayed: number;
  days: HistoryDay[];
}
export interface HistoryYear {
  key: string;
  plays: number;
  msPlayed: number;
  months: HistoryMonth[];
}

export interface HistoryOptions {
  from?: number;
  to?: number;
  timeZone: string;
}

const inRange = (p: Play, from?: number, to?: number) =>
  (from === undefined || p.endedAt >= from) && (to === undefined || p.endedAt <= to);

/** Arbre des jours écoutés : années de la plus récente à la plus ancienne, mois et jours dans l'ordre. */
export function historyTree(plays: readonly Play[], { from, to, timeZone }: HistoryOptions) {
  const local = localPartsCache(timeZone);
  const days = new Map<string, HistoryDay>();
  for (const p of plays) {
    if (!inRange(p, from, to)) continue;
    const l = local(p.endedAt);
    const key = `${l.year}-${l.month}-${l.day}`;
    const d = days.get(key) ?? { key, plays: 0, msPlayed: 0 };
    d.plays++;
    d.msPlayed += p.msPlayed;
    days.set(key, d);
  }
  const years: HistoryYear[] = [];
  for (const d of [...days.values()].sort((a, b) => b.key.localeCompare(a.key))) {
    const y = d.key.slice(0, 4);
    const m = d.key.slice(0, 7);
    let year = years.at(-1);
    if (year?.key !== y) years.push((year = { key: y, plays: 0, msPlayed: 0, months: [] }));
    let month = year.months.at(-1);
    if (month?.key !== m) year.months.push((month = { key: m, plays: 0, msPlayed: 0, days: [] }));
    month.days.push(d);
    for (const t of [year, month]) {
      t.plays += d.plays;
      t.msPlayed += d.msPlayed;
    }
  }
  // Dans une année, mois et jours dans l'ordre du calendrier (les années restent du plus récent).
  for (const year of years) {
    year.months.reverse();
    for (const month of year.months) month.days.reverse();
  }
  return years;
}

/** Écoutes d'un jour local, de la plus récente à la plus ancienne. */
export function historyOfDay(plays: readonly Play[], day: string, timeZone: string): Play[] {
  const local = localPartsCache(timeZone);
  return plays
    .filter((p) => {
      const l = local(p.endedAt);
      return `${l.year}-${l.month}-${l.day}` === day;
    })
    .sort((a, b) => b.endedAt - a.endedAt);
}
