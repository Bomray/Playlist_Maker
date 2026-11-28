import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Play } from "@/core/stats";
import { historySummary } from "./db/history";
import { createJob, currentJob, saveChunk, startJob } from "./db/import-jobs";
import { createTestDb } from "./db/test-db";
import { upsertUser } from "./db/users";
import { decodeChunk, runImportJob } from "./import-runner";
import { encodePlay } from "./stats-sync";

vi.mock("server-only", () => ({}));

let db: Awaited<ReturnType<typeof createTestDb>>;
let userId: string;

const play = (i: number): Play => ({
  endedAt: Date.UTC(2025, 0, 1) + i * 60_000,
  msPlayed: 200_000,
  kind: "music",
  title: `T${i % 50}`,
  artist: "NF",
  album: null,
  uri: `spotify:track:t${i % 50}`,
  skipped: null,
  offlineTs: 0,
});
const encode = (plays: Play[]) =>
  gzipSync(JSON.stringify(plays.map(encodePlay))).toString("base64");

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

async function prepare(chunks: Play[][]) {
  const job = await createJob(db, userId, {
    chunks: chunks.length,
    total: chunks.reduce((n, c) => n + c.length, 0),
  });
  for (const [n, c] of chunks.entries())
    expect(await saveChunk(db, userId, job.id, n, encode(c))).toBe(true);
  expect(await startJob(db, userId, job.id)).toBe(true);
  return job.id;
}

describe("import en tâche de fond", () => {
  it("décode un morceau envoyé par le navigateur", () => {
    expect(decodeChunk(encode([play(1)]))).toEqual([play(1)]);
    expect(() => decodeChunk(Buffer.from("pas du gzip").toString("base64"))).toThrow();
  });

  it("enregistre tous les morceaux, puis supprime les données envoyées", async () => {
    const all = Array.from({ length: 12_000 }, (_, i) => play(i));
    const id = await prepare([all.slice(0, 7_000), all.slice(7_000)]);
    expect(await runImportJob(db, id, 60_000)).toBe("done");
    expect(await currentJob(db, userId)).toMatchObject({
      status: "done",
      total: 12_000,
      done: 12_000,
      inserted: 12_000,
    });
    expect((await historySummary(db, userId)).plays).toBe(12_000);
    expect(await db.query("SELECT count(*)::int AS n FROM import_job_chunks")).toEqual([{ n: 0 }]);
  });

  it("budget épuisé : pause, puis reprise là où il s'était arrêté", async () => {
    const all = Array.from({ length: 12_000 }, (_, i) => play(i));
    const id = await prepare([all]);
    // Horloge qui avance d'une minute à chaque lecture : un seul lot par passage.
    let t = 0;
    const clock = () => (t += 60_000);
    expect(await runImportJob(db, id, 90_000, clock)).toBe("paused");
    expect((await currentJob(db, userId))!.done).toBe(5_000);
    expect(await runImportJob(db, id, 60_000)).toBe("done");
    expect(await currentJob(db, userId)).toMatchObject({
      status: "done",
      done: 12_000,
      inserted: 12_000,
    });
  });

  it("un seul passage à la fois, et rien avant d'avoir tous les morceaux", async () => {
    const job = await createJob(db, userId, { chunks: 2, total: 2 });
    await saveChunk(db, userId, job.id, 0, encode([play(1)]));
    expect(await startJob(db, userId, job.id)).toBe(false);
    // Morceau hors limites ou import d'un autre : refusés.
    expect(await saveChunk(db, userId, job.id, 5, encode([play(2)]))).toBe(false);
    await saveChunk(db, userId, job.id, 1, encode([play(2)]));
    expect(await startJob(db, userId, job.id)).toBe(true);
    await db.query("UPDATE import_jobs SET heartbeat = now() WHERE id = $1", [job.id]);
    expect(await runImportJob(db, job.id, 60_000)).toBe("busy");
  });

  it("contenu invalide : import en échec avec un message", async () => {
    const job = await createJob(db, userId, { chunks: 1, total: 1 });
    await saveChunk(db, userId, job.id, 0, Buffer.from("x").toString("base64"));
    await startJob(db, userId, job.id);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await runImportJob(db, job.id, 60_000)).toBe("failed");
    expect((await currentJob(db, userId))!.status).toBe("failed");
  });
});
