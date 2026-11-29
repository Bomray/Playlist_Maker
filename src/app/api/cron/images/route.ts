// POST /api/cron/images : appelée toutes les heures par GitHub Actions, après la collecte.
// Complète en tâche de fond les pochettes et photos d'artistes pas encore affichées.
import { getDb } from "@/lib/db";
import { rejectUnlessCron } from "@/lib/cron-auth";
import { fillImages } from "@/providers/deezer/fill";

export const maxDuration = 300;
/**
 * 4 min par heure, sous la limite de 300 s : Deezer n'a pas de quota journalier, seulement un
 * débit (~9 requêtes/s, géré par son client).
 */
const BUDGET_MS = 240_000;

export async function POST(request: Request): Promise<Response> {
  const rejected = rejectUnlessCron(request);
  if (rejected) return rejected;

  const result = await fillImages({ db: getDb() }, BUDGET_MS);
  // Seulement des compteurs : les journaux d'un dépôt public sont visibles par tous.
  return Response.json(result);
}
