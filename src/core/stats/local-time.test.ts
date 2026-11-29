import { describe, expect, it } from "vitest";
import { localPartsCache } from "./local-time";

/** Débuts des jours UTC où le décalage du fuseau change, sur deux ans à partir de `start`. */
function dstDays(timeZone: string, start: number): number[] {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });
  const offset = (t: number) => fmt.formatToParts(t).find((p) => p.type === "timeZoneName")?.value;
  const days: number[] = [];
  for (let d = start; d < start + 2 * 365 * 86_400_000; d += 86_400_000) {
    if (offset(d) !== offset(d + 86_400_000)) days.push(d + 86_400_000);
  }
  return days;
}

describe("heure locale rapide", () => {
  it("correspond à Intl dans plusieurs fuseaux, y compris aux changements d'heure", () => {
    const zones = [
      "Europe/Paris",
      "America/New_York",
      "Asia/Kolkata",
      "Asia/Kathmandu",
      "Australia/Lord_Howe",
      "UTC",
    ];
    // Toutes les 47 min 13 s sur deux ans (un pas qui ne tombe jamais deux fois à la même
    // heure), plus toutes les 5 min autour de chaque changement d'heure : léger pour la CI.
    const start = Date.UTC(2024, 0, 1);
    for (const timeZone of zones) {
      const local = localPartsCache(timeZone);
      const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        hourCycle: "h23",
      });
      const times: number[] = [];
      for (let t = start; t < start + 2 * 365 * 86_400_000; t += 2_833_000) times.push(t);
      for (const day of dstDays(timeZone, start)) {
        for (let t = day - 86_400_000; t < day + 86_400_000; t += 300_000) times.push(t);
      }
      for (const t of times) {
        const p = Object.fromEntries(fmt.formatToParts(t).map((x) => [x.type, x.value]));
        const l = local(t);
        if (l.dayKey !== `${p.year}-${p.month}-${p.day}` || l.hour !== Number(p.hour) % 24) {
          throw new Error(
            `${timeZone} ${new Date(t).toISOString()} : ${l.dayKey} ${l.hour} au lieu de ${p.year}-${p.month}-${p.day} ${p.hour}`,
          );
        }
      }
    }
    expect(true).toBe(true);
  });

  it("jour de la semaine et clés", () => {
    // Dimanche 31 décembre 2023, 23 h 30 à Paris.
    const l = localPartsCache("Europe/Paris")(Date.parse("2023-12-31T22:30:00Z"));
    expect(l).toMatchObject({
      year: "2023",
      month: "12",
      day: "31",
      weekday: 6,
      hour: 23,
      monthKey: "2023-12",
      dayKey: "2023-12-31",
    });
  });
});
