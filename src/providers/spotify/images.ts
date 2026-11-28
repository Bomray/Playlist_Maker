// Remplissage en tâche de fond des images, par la recherche Spotify (voir image-search.ts) :
// les titres puis les artistes les plus écoutés, par lots, jusqu'à épuisement du budget.
// Débit modeste : le quota de Spotify en Development Mode n'est pas publié.
import { artistsToFill, tracksToFill } from "@/lib/db/images";
import { systemClock } from "@/lib/rate-limit";
import { artistJob, interleave, runImageJobs, trackJob } from "./image-jobs";
import { createImageSearch, type ImageSearchDeps } from "./image-search";

export interface FillResult {
  tracks: number;
  artists: number;
  /** Arrêt : Spotify limite la recherche ; reprise à la date mémorisée en base. */
  blocked: boolean;
  failed: number;
}

const PER_SECOND = 3;

export async function fillImages(deps: ImageSearchDeps, budgetMs: number): Promise<FillResult> {
  const clock = deps.clock ?? systemClock;
  const deadline = clock.now() + budgetMs;
  const search = createImageSearch(deps, PER_SECOND);
  const result: FillResult = { tracks: 0, artists: 0, blocked: false, failed: 0 };
  if (await search.blocked()) return { ...result, blocked: true };

  while (clock.now() < deadline) {
    const [tracks, artists] = await Promise.all([
      tracksToFill(deps.db, 30),
      artistsToFill(deps.db, 10),
    ]);
    if (tracks.length + artists.length === 0) break;
    const jobs = interleave(
      tracks.map((t) => trackJob(deps.db, search, t)),
      artists.map((a) => artistJob(deps.db, search, a)),
    );
    const run = await runImageJobs(jobs, { parallel: 1, deadline, clock });
    // Les lots alternent titres et artistes : on répartit le compte au prorata.
    const share = tracks.length / (tracks.length + artists.length);
    result.tracks += Math.round(run.done * share);
    result.artists += run.done - Math.round(run.done * share);
    result.failed += run.failed;
    if (run.blocked) return { ...result, blocked: true };
    // Que des échecs (panne de Spotify) : inutile de boucler sur les mêmes entrées.
    if (run.done === 0) break;
  }
  return result;
}
