// POST /api/stats/import-jobs/{id}/start : tous les morceaux sont arrivés, le serveur
// enregistre les écoutes en tâche de fond. La réponse part tout de suite : la page peut
// être fermée.
import { after } from "next/server";
import { getDb } from "@/lib/db";
import { startJob } from "@/lib/db/import-jobs";
import { continueImport } from "@/lib/import-scheduler";
import { httpStatusFor, toUserError } from "@/lib/user-error";
import { requireUserId } from "@/providers/spotify/session";

/** Le traitement continue après la réponse (`after`), dans la durée de la fonction. */
export const maxDuration = 300;

export async function POST(
  _request: Request,
  ctx: RouteContext<"/api/stats/import-jobs/[id]/start">,
): Promise<Response> {
  const { id } = await ctx.params;
  try {
    if (!(await startJob(getDb(), await requireUserId(), id)))
      return Response.json({ error: "Import introuvable ou incomplet" }, { status: 409 });
  } catch (e) {
    const error = toUserError(e);
    return Response.json({ error }, { status: httpStatusFor(error.kind) });
  }
  after(() => continueImport(id));
  return Response.json({ started: true }, { status: 202 });
}
