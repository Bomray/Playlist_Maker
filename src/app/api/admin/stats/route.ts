// GET /api/admin/stats : chiffres du back-office. 404 pour qui n'est pas administrateur (on ne
// révèle pas que la route existe).
import { adminAccess } from "@/lib/admin";
import { getDb } from "@/lib/db";
import { adminStats } from "@/lib/db/admin-stats";
import { readSpotifySession } from "@/providers/spotify/session";

export async function GET(): Promise<Response> {
  const session = await readSpotifySession();
  const access = await adminAccess(session?.userId ?? null);
  if (access.status !== "allowed") return Response.json({ error: "Introuvable" }, { status: 404 });
  return Response.json(await adminStats(getDb()), { headers: { "cache-control": "no-store" } });
}
