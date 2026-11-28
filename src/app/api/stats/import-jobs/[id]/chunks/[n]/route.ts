// PUT /api/stats/import-jobs/{id}/chunks/{n} : un morceau d'écoutes (JSON compressé en gzip
// par le navigateur, ~1 Mo). Stocké tel quel en attendant le traitement.
import { getDb } from "@/lib/db";
import { saveChunk } from "@/lib/db/import-jobs";
import { httpStatusFor, toUserError } from "@/lib/user-error";
import { requireUserId } from "@/providers/spotify/session";

/** Sous la limite de ~4,5 Mo d'une requête sur Vercel. */
const MAX_BYTES = 4_000_000;

export async function PUT(
  request: Request,
  ctx: RouteContext<"/api/stats/import-jobs/[id]/chunks/[n]">,
): Promise<Response> {
  // Type de contenu imposé : un autre site ne peut pas l'envoyer sans requête préalable (CORS).
  if (request.headers.get("content-type") !== "application/gzip") {
    return Response.json({ error: "Content-Type application/gzip attendu" }, { status: 415 });
  }
  const { id, n } = await ctx.params;
  const index = Number(n);
  if (!Number.isInteger(index) || index < 0)
    return Response.json({ error: "Numéro de morceau invalide" }, { status: 400 });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_BYTES)
    return Response.json({ error: "Morceau vide ou trop gros" }, { status: 413 });
  try {
    const saved = await saveChunk(
      getDb(),
      await requireUserId(),
      id,
      index,
      Buffer.from(bytes).toString("base64"),
    );
    if (!saved)
      return Response.json({ error: "Import introuvable ou déjà lancé" }, { status: 404 });
    return new Response(null, { status: 204 });
  } catch (e) {
    const error = toUserError(e);
    return Response.json({ error }, { status: httpStatusFor(error.kind) });
  }
}
