import { describe, expect, it } from "vitest";
import { historyOfDay, historyTree } from "./history";
import type { Play } from "./parse";

const play = (iso: string, title: string, msPlayed = 60_000): Play => ({
  endedAt: Date.parse(iso),
  msPlayed,
  kind: "music",
  title,
  artist: "NF",
  album: null,
  uri: null,
  skipped: null,
  offlineTs: 0,
});

const plays = [
  play("2024-12-31T22:30:00Z", "A"), // 23 h 30 à Paris : 31 décembre
  play("2024-12-31T23:30:00Z", "B"), // 0 h 30 à Paris : 1er janvier 2025
  play("2025-01-01T10:00:00Z", "C"),
  play("2025-02-03T10:00:00Z", "D", 120_000),
];
const paris = { timeZone: "Europe/Paris" };

describe("historique", () => {
  it("arbre année → mois → jour dans le fuseau local, mois et jours dans l'ordre", () => {
    const tree = historyTree(plays, paris);
    expect(tree.map((y) => [y.key, y.plays])).toEqual([
      ["2025", 3],
      ["2024", 1],
    ]);
    expect(tree[0]!.months.map((m) => [m.key, m.plays, m.msPlayed])).toEqual([
      ["2025-01", 2, 120_000],
      ["2025-02", 1, 120_000],
    ]);
    expect(tree[0]!.months[0]!.days).toEqual([{ key: "2025-01-01", plays: 2, msPlayed: 120_000 }]);
  });

  it("jours d'un mois du 1er au dernier", () => {
    const tree = historyTree(
      [
        play("2025-03-20T10:00:00Z", "X"),
        play("2025-03-02T10:00:00Z", "Y"),
        play("2025-03-11T10:00:00Z", "Z"),
      ],
      paris,
    );
    expect(tree[0]!.months[0]!.days.map((d) => d.key)).toEqual([
      "2025-03-02",
      "2025-03-11",
      "2025-03-20",
    ]);
  });

  it("respecte la période", () => {
    const tree = historyTree(plays, { ...paris, from: Date.parse("2025-02-01T00:00:00Z") });
    expect(tree.map((y) => y.key)).toEqual(["2025"]);
    expect(tree[0]!.plays).toBe(1);
  });

  it("écoutes d'un jour, la plus récente en premier", () => {
    expect(historyOfDay(plays, "2025-01-01", "Europe/Paris").map((p) => p.title)).toEqual([
      "C",
      "B",
    ]);
    expect(historyOfDay(plays, "2025-01-01", "UTC").map((p) => p.title)).toEqual(["C"]);
  });
});
