// POST /api/cron/images : appelée toutes les heures par GitHub Actions, après la collecte.
// Complète en tâche de fond les pochettes et photos d'artistes pas encore affichées.
import { getDb } from "@/lib/db";
import { rejectUnlessCron } from "@/lib/cron-auth";
import { cachedAppToken } from "@/providers/spotify/app-token";
import { fillImages } from "@/providers/spotify/images";

export const maxDuration = 300;
/**
 * 1 min par heure (~180 recherches) : le quota journalier de Spotify en Development Mode n'est
 * pas publié, et celui des routes de catalogue a été épuisé le 28/11/2026. Ce qui s'affiche
 * est de toute façon cherché à la demande.
 */
const BUDGET_MS = 60_000;

export async function POST(request: Request): Promise<Response> {
  const rejected = rejectUnlessCron(request);
  if (rejected) return rejected;

  const result = await fillImages({ db: getDb(), getToken: cachedAppToken }, BUDGET_MS);
  // Seulement des compteurs : les journaux d'un dépôt public sont visibles par tous.
  return Response.json(result);
}
