// GET /api/stats/sources : d'où vient l'historique enregistré de l'utilisateur connecté.
import { getDb } from "@/lib/db";
import { historySources } from "@/lib/db/history-sources";
import { httpStatusFor, toUserError } from "@/lib/user-error";
import { requireUserId } from "@/providers/spotify/session";

export async function GET(): Promise<Response> {
  try {
    return Response.json(await historySources(getDb(), await requireUserId()));
  } catch (e) {
    const error = toUserError(e);
    return Response.json({ error }, { status: httpStatusFor(error.kind) });
  }
}
