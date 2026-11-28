// Remplissage à la demande : les images qui manquent parmi ce que la page affiche sont
// cherchées tout de suite (recherche Spotify, en parallèle, quelques secondes).
import type { MissingImages } from "@/lib/db/images-missing";
import { systemClock } from "@/lib/rate-limit";
import { albumJob, artistJob, interleave, runImageJobs, trackJob } from "./image-jobs";
import { createImageSearch, type ImageSearchDeps } from "./image-search";

const PARALLEL = 3;
const PER_SECOND = 6;

export async function fillMissing(
  deps: ImageSearchDeps,
  missing: MissingImages,
  budgetMs: number,
): Promise<{ done: number; blocked: boolean }> {
  const search = createImageSearch(deps, PER_SECOND);
  if (await search.blocked()) return { done: 0, blocked: true };
  const { db } = deps;
  const jobs = interleave(
    missing.tracks.map((t) => trackJob(db, search, t)),
    missing.artists.map((a) => artistJob(db, search, a)),
    missing.albums.map((a) => albumJob(db, search, a.artist, a.album)),
  );
  const clock = deps.clock ?? systemClock;
  const { done, blocked } = await runImageJobs(jobs, {
    parallel: PARALLEL,
    deadline: clock.now() + budgetMs,
    clock,
  });
  return { done, blocked };
}
