// GET /api/social/leaderboard?from=&to= : classement des utilisateurs qui ont choisi d'y
// apparaître. Bornes en ms, calculées par le navigateur dans son fuseau (comme la page Stats).
// Réservé à ceux qui apparaissent eux-mêmes dans le classement : on voit si on est vu.
import { z } from "zod";
import { getDb } from "@/lib/db";
import { isPublicProfile, leaderboard, leaderboardYears } from "@/lib/db/leaderboard";
import { httpStatusFor, toUserError } from "@/lib/user-error";
import { requireUserId } from "@/providers/spotify/session";

const ms = z.coerce.number().int().nonnegative().optional();
const QuerySchema = z.object({ from: ms, to: ms });

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const parsed = QuerySchema.safeParse({
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
  });
  if (!parsed.success) return Response.json({ error: "Bornes invalides" }, { status: 400 });
  try {
    const userId = await requireUserId();
    const db = getDb();
    if (!(await isPublicProfile(db, userId))) return Response.json({ visible: false });
    const [entries, years] = await Promise.all([
      leaderboard(db, parsed.data),
      leaderboardYears(db),
    ]);
    return Response.json({
      visible: true,
      years,
      entries: entries.map((e) => ({ ...e, me: e.userId === userId })),
    });
  } catch (e) {
    const error = toUserError(e);
    return Response.json({ error }, { status: httpStatusFor(error.kind) });
  }
}
