import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Play } from "@/core/stats";
import { importPlays } from "./history";
import { saveTrackImage } from "./images";
import {
  claimMetadata,
  metadataProgress,
  releaseMetadata,
  trackArtistsSince,
  userTracksToFill,
} from "./metadata-progress";
import { createTestDb } from "./test-db";
import { upsertUser } from "./users";

let db: Awaited<ReturnType<typeof createTestDb>>;
let userId: string;

const play = (n: number, title: string, ms: number): Play => ({
  endedAt: Date.UTC(2025, 0, 1) + n * 60_000,
  msPlayed: ms,
  kind: "music",
  title,
  artist: "NF",
  album: null,
  uri: `spotify:track:${title}`,
  skipped: null,
  offlineTs: 0,
});

beforeEach(async () => {
  db = await createTestDb();
  userId = (
    await upsertUser(db, {
      spotifyUserId: "u",
      displayName: null,
      tokens: { accessTokenEnc: "a", refreshTokenEnc: "r", expiresAt: new Date(), scope: "" },
    })
  ).id;
  await importPlays(
    db,
    userId,
    [play(1, "court", 60_000), play(2, "long", 300_000), play(3, "long", 300_000)],
    "import",
  );
});
afterEach(() => db.close());

describe("remplissage par utilisateur", () => {
  it("titres les plus écoutés d'abord, puis avancement par temps d'écoute", async () => {
    const todo = await userTracksToFill(db, userId, 10);
    expect(todo.map((t) => t.title)).toEqual(["long", "court"]);
    expect(await metadataProgress(db, userId)).toEqual({ total: 2, done: 0, timeShare: 0 });

    const before = Date.now() - 1_000;
    await saveTrackImage(db, todo[0]!, {
      imageUrl: null,
      artistSpotifyId: null,
      artists: ["NF", "Feat"],
    });
    const progress = await metadataProgress(db, userId);
    expect(progress).toMatchObject({ total: 2, done: 1 });
    expect(progress.timeShare).toBeCloseTo(600_000 / 660_000);

    // La page ne récupère que les morceaux complétés depuis sa dernière mise à jour.
    const { rows, now } = await trackArtistsSince(db, userId, before);
    expect(rows).toEqual([[todo[0]!.id, ["NF", "Feat"]]]);
    expect((await trackArtistsSince(db, userId, now + 1_000)).rows).toEqual([]);
  });

  it("un seul passage à la fois par utilisateur", async () => {
    expect(await claimMetadata(db, userId)).toBe(true);
    expect(await claimMetadata(db, userId)).toBe(false);
    await releaseMetadata(db, userId);
    expect(await claimMetadata(db, userId)).toBe(true);
  });
});
