import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { blockApi, blockedUntil } from "./api-blocks";
import { createTestDb } from "./test-db";

let db: Awaited<ReturnType<typeof createTestDb>>;
beforeEach(async () => {
  db = await createTestDb();
});
afterEach(() => db.close());

describe("blocages d'API", () => {
  it("bloqué jusqu'à la date donnée, puis libre", async () => {
    const now = Date.UTC(2026, 10, 28, 12);
    expect(await blockedUntil(db, "spotify", now)).toBeNull();
    await blockApi(db, "spotify", now + 3_600_000);
    expect(await blockedUntil(db, "spotify", now)).toBe(now + 3_600_000);
    expect(await blockedUntil(db, "spotify", now + 3_600_001)).toBeNull();
  });

  it("garde la date la plus lointaine", async () => {
    await blockApi(db, "spotify", Date.UTC(2030, 0, 2));
    await blockApi(db, "spotify", Date.UTC(2030, 0, 1));
    expect(await blockedUntil(db, "spotify", Date.UTC(2029, 0, 1))).toBe(Date.UTC(2030, 0, 2));
  });
});
