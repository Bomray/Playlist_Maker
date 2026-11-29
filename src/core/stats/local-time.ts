// Date UTC → année / mois / jour / jour de semaine / heure dans un fuseau, très souvent
// (une fois par écoute, ~300 000 fois). Intl est lent : on ne lui demande que le décalage
// horaire, une fois par jour UTC (deux s'il change ce jour-là, à l'heure d'été), puis tout se
// calcule par arithmétique sur la date décalée. Les résultats sont gardés par heure locale.

export interface LocalParts {
  year: string;
  /** « 03 » */
  month: string;
  /** « 14 » */
  day: string;
  /** 0 = lundi … 6 = dimanche */
  weekday: number;
  hour: number;
  /** « 2025-03 » */
  monthKey: string;
  /** « 2025-03-14 » */
  dayKey: string;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
// Les décalages et leurs changements tombent sur des multiples de 15 min (Inde, Népal…).
const SLOT_MS = 15 * MINUTE_MS;

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));

export function localPartsCache(timeZone: string): (t: number) => LocalParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  });
  /** Décalage (ms) du fuseau à l'instant `t` (arrondi à la minute). */
  const offsetAt = (t: number): number => {
    const p: Record<string, number> = {};
    for (const part of fmt.formatToParts(t))
      if (part.type !== "literal") p[part.type] = Number(part.value);
    const local = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour! % 24, p.minute!);
    return local - Math.floor(t / MINUTE_MS) * MINUTE_MS;
  };
  // Décalage constant sur le jour UTC, ou `null` s'il change dans la journée.
  const byDay = new Map<number, number | null>();
  const bySlot = new Map<number, number>();
  const offset = (t: number): number => {
    const day = Math.floor(t / DAY_MS);
    let o = byDay.get(day);
    if (o === undefined) {
      const start = offsetAt(day * DAY_MS);
      o = start === offsetAt(day * DAY_MS + DAY_MS - MINUTE_MS) ? start : null;
      byDay.set(day, o);
    }
    if (o !== null) return o;
    const slot = Math.floor(t / SLOT_MS);
    let s = bySlot.get(slot);
    if (s === undefined) bySlot.set(slot, (s = offsetAt(slot * SLOT_MS)));
    return s;
  };

  const byHour = new Map<number, LocalParts>();
  return (t) => {
    const shifted = t + offset(t);
    const hourKey = Math.floor(shifted / HOUR_MS);
    let parts = byHour.get(hourKey);
    if (!parts) {
      const d = new Date(hourKey * HOUR_MS);
      const year = String(d.getUTCFullYear());
      const month = pad(d.getUTCMonth() + 1);
      const day = pad(d.getUTCDate());
      parts = {
        year,
        month,
        day,
        weekday: (d.getUTCDay() + 6) % 7,
        hour: d.getUTCHours(),
        monthKey: `${year}-${month}`,
        dayKey: `${year}-${month}-${day}`,
      };
      byHour.set(hourKey, parts);
    }
    return parts;
  };
}
