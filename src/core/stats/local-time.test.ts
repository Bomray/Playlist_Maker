import { describe, expect, it } from "vitest";
import { localPartsCache } from "./local-time";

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
    // Toutes les 7 min 13 s sur deux ans : couvre les passages à l'heure d'été et d'hiver.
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
      for (let t = start; t < start + 2 * 365 * 86_400_000; t += 433_000) {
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
