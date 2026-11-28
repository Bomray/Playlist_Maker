// POST /api/cron/images : appelée toutes les heures par GitHub Actions, après la collecte.
// Cherche les pochettes et photos d'artistes manquantes pendant 4 min au plus (spike 3 :
// ~9 300 titres et ~2 700 artistes pour un gros historique, soit quelques heures au total).
import { getDb } from "@/lib/db";
import { rejectUnlessCron } from "@/lib/cron-auth";
import { cachedAppToken } from "@/providers/spotify/app-token";
import { fillImages } from "@/providers/spotify/images";

export const maxDuration = 300;
/** Marge sous la limite de Vercel (300 s) pour répondre proprement. */
const BUDGET_MS = 240_000;

export async function POST(request: Request): Promise<Response> {
  const rejected = rejectUnlessCron(request);
  if (rejected) return rejected;

  const result = await fillImages({ db: getDb(), getToken: cachedAppToken }, BUDGET_MS);
  // Seulement des compteurs : les journaux d'un dépôt public sont visibles par tous.
  return Response.json(result);
}
