import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Play } from "@/core/stats";
import { importPlays } from "./history";
import { historySources } from "./history-sources";
import { createTestDb } from "./test-db";
import { upsertUser } from "./users";

let db: Awaited<ReturnType<typeof createTestDb>>;
let userId: string;

const play = (iso: string, title: string): Play => ({
  endedAt: Date.parse(iso),
  msPlayed: 200_000,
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
});
afterEach(() => db.close());

describe("origine de l'historique", () => {
  it("sans rien : zéros", async () => {
    expect(await historySources(db, userId)).toEqual({
      imported: 0,
      collected: 0,
      collectedHidden: 0,
      importFrom: null,
      importTo: null,
    });
  });

  it("export, relevés et relevés couverts par l'export", async () => {
    await importPlays(
      db,
      userId,
      [play("2025-01-01T10:00:00Z", "a"), play("2025-03-01T10:00:00Z", "b")],
      "import",
    );
    await importPlays(
      db,
      userId,
      [play("2025-02-01T10:00:00Z", "c"), play("2025-04-01T10:00:00Z", "d")],
      "api",
    );
    expect(await historySources(db, userId)).toEqual({
      imported: 2,
      collected: 2,
      collectedHidden: 1,
      importFrom: Date.parse("2025-01-01T10:00:00Z"),
      importTo: Date.parse("2025-03-01T10:00:00Z"),
    });
  });
});
