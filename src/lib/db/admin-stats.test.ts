import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Play } from "@/core/stats";
import { adminStats } from "./admin-stats";
import { importPlays } from "./history";
import { createTestDb } from "./test-db";
import { upsertUser } from "./users";

let db: Awaited<ReturnType<typeof createTestDb>>;

beforeEach(async () => {
  db = await createTestDb();
});
afterEach(() => db.close());

const play = (offsetMin: number, title: string): Play => ({
  endedAt: Date.now() - offsetMin * 60_000,
  msPlayed: 120_000,
  kind: "music",
  title,
  artist: "NF",
  album: "Perception",
  uri: `spotify:track:${title}`,
  skipped: null,
  offlineTs: 0,
});

describe("back-office", () => {
  it("chiffres globaux, séries par heure, utilisateurs, base", async () => {
    const { id } = await upsertUser(db, {
      spotifyUserId: "u",
      displayName: "Moi",
      tokens: { accessTokenEnc: "a", refreshTokenEnc: "r", expiresAt: new Date(), scope: "" },
    });
    await importPlays(db, id, [play(60 * 24 * 400, "a")], "import");
    await importPlays(db, id, [play(30, "b"), play(10, "c")], "api");

    const s = await adminStats(db);
    expect(s.overview).toMatchObject({
      users: 1,
      plays: 3,
      imported: 1,
      collected: 2,
      tracks: 3,
      artists: 1,
      albums: 1,
      collected_24h: 2,
    });
    expect(s.hourly.hours).toHaveLength(48);
    expect(s.hourly.collected.reduce((a, b) => a + b, 0)).toBe(2);
    expect(s.users).toEqual([
      expect.objectContaining({ displayName: "Moi", imported: 1, collected: 2, collecting: false }),
    ]);
    expect(s.database.size).toBeGreaterThan(0);
    expect(s.database.tables.map((t) => t.name)).toContain("plays");
  });
});
