// Remplissage des métadonnées par Deezer : tâche horaire (tout), à la demande (ce qui est
// affiché) et pour un utilisateur après son import (ses titres les plus écoutés d'abord).
import { artistsToFill, tracksToFill } from "@/lib/db/images";
import type { MissingImages } from "@/lib/db/images-missing";
import { userArtistsToFill, userTracksToFill } from "@/lib/db/metadata-progress";
import type { Db } from "@/lib/db/types";
import { type Clock, systemClock } from "@/lib/rate-limit";
import { createDeezerMetadata, type MetadataSource } from "./metadata";
import {
  albumJob,
  artistJob,
  interleave,
  type ImageJob,
  runImageJobs,
  trackJob,
} from "./metadata-jobs";

export interface FillDeps {
  db: Db;
  source?: MetadataSource;
  clock?: Clock;
}

/** Recherches en parallèle : le client Deezer limite déjà le débit (~9 requêtes/s). */
const PARALLEL = 4;

export interface FillResult {
  done: number;
  /** Arrêt : Deezer limite le débit malgré les nouvelles tentatives. */
  blocked: boolean;
  failed: number;
  /** Plus rien à chercher. */
  finished: boolean;
}

/** Lots successifs jusqu'au budget, ou jusqu'à ce que `next` ne renvoie plus rien. */
async function fillLoop(
  deps: FillDeps,
  budgetMs: number,
  next: (source: MetadataSource) => Promise<ImageJob[]>,
): Promise<FillResult> {
  const clock = deps.clock ?? systemClock;
  const deadline = clock.now() + budgetMs;
  const source = deps.source ?? createDeezerMetadata();
  const result: FillResult = { done: 0, blocked: false, failed: 0, finished: false };
  while (clock.now() < deadline) {
    const jobs = await next(source);
    if (jobs.length === 0) return { ...result, finished: true };
    const run = await runImageJobs(jobs, { parallel: PARALLEL, deadline, clock });
    result.done += run.done;
    result.failed += run.failed;
    if (run.blocked) return { ...result, blocked: true };
    // Que des échecs (panne de Deezer) : inutile de boucler sur les mêmes entrées.
    if (run.done === 0) return result;
  }
  return result;
}

/** Tâche horaire : tout ce qui manque, titres et artistes les plus écoutés d'abord. */
export function fillImages(deps: FillDeps, budgetMs: number): Promise<FillResult> {
  return fillLoop(deps, budgetMs, async (source) => {
    const [tracks, artists] = await Promise.all([
      tracksToFill(deps.db, 40),
      artistsToFill(deps.db, 10),
    ]);
    return interleave(
      tracks.map((t) => trackJob(deps.db, source, t)),
      artists.map((a) => artistJob(deps.db, source, a)),
    );
  });
}

/** Après un import : les titres et artistes de cet utilisateur, par temps d'écoute. */
export function fillForUser(deps: FillDeps, userId: string, budgetMs: number): Promise<FillResult> {
  return fillLoop(deps, budgetMs, async (source) => {
    const [tracks, artists] = await Promise.all([
      userTracksToFill(deps.db, userId, 40),
      userArtistsToFill(deps.db, userId, 10),
    ]);
    return interleave(
      tracks.map((t) => trackJob(deps.db, source, t)),
      artists.map((a) => artistJob(deps.db, source, a)),
    );
  });
}

/** À la demande : ce qui manque parmi ce que la page affiche. */
export async function fillMissing(
  deps: FillDeps,
  missing: MissingImages,
  budgetMs: number,
): Promise<{ done: number; blocked: boolean }> {
  const source = deps.source ?? createDeezerMetadata();
  const { db } = deps;
  const clock = deps.clock ?? systemClock;
  const jobs = interleave(
    missing.tracks.map((t) => trackJob(db, source, t)),
    missing.artists.map((a) => artistJob(db, source, a)),
    missing.albums.map((a) => albumJob(db, source, a.artist, a.album)),
  );
  const { done, blocked } = await runImageJobs(jobs, {
    parallel: PARALLEL,
    deadline: clock.now() + budgetMs,
    clock,
  });
  return { done, blocked };
}
