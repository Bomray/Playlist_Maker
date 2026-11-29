// GET /api/stats/track-artists?since= : artistes des morceaux de l'utilisateur complétés depuis
// `since` (ms). La page met à jour ses featurings sans retélécharger tout l'historique.
import { z } from "zod";
import { getDb } from "@/lib/db";
import { trackArtistsSince } from "@/lib/db/metadata-progress";
import { httpStatusFor, toUserError } from "@/lib/user-error";
import { requireUserId } from "@/providers/spotify/session";

export async function GET(request: Request): Promise<Response> {
  const since = z.coerce
    .number()
    .int()
    .nonnegative()
    .safeParse(new URL(request.url).searchParams.get("since") ?? "0");
  if (!since.success) return Response.json({ error: "since invalide" }, { status: 400 });
  try {
    return Response.json(await trackArtistsSince(getDb(), await requireUserId(), since.data));
  } catch (e) {
    const error = toUserError(e);
    return Response.json({ error }, { status: httpStatusFor(error.kind) });
  }
}
