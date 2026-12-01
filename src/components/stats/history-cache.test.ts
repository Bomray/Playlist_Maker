import { describe, expect, it } from "vitest";
import type { PlayRow } from "@/lib/db/history";
import { type CachedHistory, packRows, unpackRows } from "./history-cache";

describe("historique gardé dans le navigateur", () => {
  it("colonnes compactes : aller-retour sans perte", () => {
    const rows: PlayRow[] = [
      [12, 1_704_067_200_000, 183_000, false, 0],
      [7, 1_704_067_380_000, 5_000, true, 1_704_067_000_123],
      [7, 1_704_067_500_000, 200_000, null, 0],
    ];
    const cached: CachedHistory = {
      userId: "u",
      plays: 3,
      last: rows[2]![1],
      savedAt: 0,
      tracks: [],
      ...packRows(rows),
    };
    expect(unpackRows(cached)).toEqual(rows);
  });
});
