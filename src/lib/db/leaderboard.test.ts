import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Play } from "@/core/stats";
import { importPlays } from "./history";
import { isPublicProfile, leaderboard, leaderboardYears, setPublicProfile } from "./leaderboard";
import { createTestDb } from "./test-db";
import { upsertUser } from "./users";

let db: Awaited<ReturnType<typeof createTestDb>>;

const user = async (sp: string, name: string) =>
  (
    await upsertUser(db, {
      spotifyUserId: sp,
      displayName: name,
      avatarUrl: `https://i.scdn.co/image/${sp}`,
      tokens: { accessTokenEnc: "a", refreshTokenEnc: "r", expiresAt: new Date(), scope: "" },
    })
  ).id;

const play = (iso: string, ms: number, kind: Play["kind"] = "music"): Play => ({
  endedAt: Date.parse(iso),
  msPlayed: ms,
  kind,
  title: `T ${iso}`,
  artist: "NF",
  album: null,
  uri: null,
  skipped: null,
  offlineTs: 0,
});

beforeEach(async () => {
  db = await createTestDb();
});
afterEach(() => db.close());

describe("classement", () => {
  it("seulement ceux qui l'ont accepté, triés par temps d'écoute", async () => {
    const alice = await user("a", "Alice");
    const bob = await user("b", "Bob");
    const carl = await user("c", "Carl");
    await importPlays(db, alice, [play("2025-01-01T10:00:00Z", 600_000)], "import");
    await importPlays(
      db,
      bob,
      [play("2025-01-01T10:00:00Z", 900_000), play("2025-01-02T10:00:00Z", 10_000)],
      "import",
    );
    await importPlays(db, carl, [play("2025-01-01T10:00:00Z", 9_000_000)], "import");
    expect(await isPublicProfile(db, alice)).toBe(false);
    await setPublicProfile(db, alice, true);
    await setPublicProfile(db, bob, true);

    const board = await leaderboard(db, {});
    expect(board.map((e) => [e.displayName, e.msPlayed, e.plays])).toEqual([
      ["Bob", 910_000, 1], // la lecture de 10 s compte dans le temps, pas dans les écoutes
      ["Alice", 600_000, 1],
    ]);
    expect(board[0]).toMatchObject({ avatarUrl: "https://i.scdn.co/image/b", partial: false });
    expect(await leaderboardYears(db)).toEqual([2025]);
  });

  it("période, podcasts exclus, « l'export fait foi », historique partiel signalé", async () => {
    const alice = await user("a", "Alice");
    const bob = await user("b", "Bob");
    await setPublicProfile(db, alice, true);
    await setPublicProfile(db, bob, true);
    await importPlays(
      db,
      alice,
      [play("2025-01-01T10:00:00Z", 600_000), play("2025-01-03T10:00:00Z", 600_000)],
      "import",
    );
    await importPlays(
      db,
      alice,
      // Couverte par l'export : ignorée ; après l'export : comptée (durée estimée).
      [play("2025-01-02T10:00:00Z", 999_000), play("2025-02-01T10:00:00Z", 300_000)],
      "api",
    );
    await importPlays(
      db,
      bob,
      [play("2025-02-01T09:00:00Z", 200_000), play("2025-02-01T11:00:00Z", 999_000, "podcast")],
      "api",
    );

    const all = await leaderboard(db, {});
    expect(all.map((e) => [e.displayName, e.msPlayed])).toEqual([
      ["Alice", 1_500_000],
      ["Bob", 200_000],
    ]);
    expect(all[0]!.estimatedShare).toBeCloseTo(0.2);
    expect(all[1]).toMatchObject({ partial: true, estimatedShare: 1 });

    const feb = await leaderboard(db, { from: Date.parse("2025-02-01T00:00:00Z") });
    expect(feb.map((e) => [e.displayName, e.msPlayed])).toEqual([
      ["Alice", 300_000],
      ["Bob", 200_000],
    ]);
    // Personne sur la période : tout le monde à 0, toujours listé.
    const empty = await leaderboard(db, { to: Date.parse("2020-01-01T00:00:00Z") });
    expect(empty.map((e) => e.msPlayed)).toEqual([0, 0]);
  });
});
