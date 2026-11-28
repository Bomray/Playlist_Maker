// POST /api/stats/images : adresses des pochettes et photos connues pour les entrées affichées
// (tops, mosaïque). Réservé aux comptes connectés : les images sont en cache dans la base.
import { z } from "zod";
import { getDb } from "@/lib/db";
import { findImages } from "@/lib/db/images";
import { findMissing } from "@/lib/db/images-missing";
import { cachedAppToken } from "@/providers/spotify/app-token";
import { fillMissing } from "@/providers/spotify/images-on-demand";
import { httpStatusFor, toUserError } from "@/lib/user-error";
import { requireUserId } from "@/providers/spotify/session";

/** Ce que la page affiche au plus d'un coup (tops de 100, mosaïque). */
const MAX = 300;
const text = z.string().max(500);
/** Recherches lancées par requête (titres et albums, puis artistes), dans l'ordre affiché. */
const PER_REQUEST = 20;
/** Au-delà, on répond avec ce qu'on a ; la page redemande la suite. */
const BUDGET_MS = 6_000;

export const maxDuration = 30;

const BodySchema = z.object({
  tracks: z.array(z.object({ key: text, artist: text, title: text })).max(MAX),
  artists: z.array(text).max(MAX),
  albums: z.array(z.object({ key: text, artist: text, album: text })).max(MAX),
});

export async function POST(request: Request): Promise<Response> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Content-Type application/json attendu" }, { status: 415 });
  }
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: "Corps attendu : { tracks, artists, albums }" }, { status: 400 });
  try {
    await requireUserId();
    const db = getDb();
    const req = parsed.data;
    let found = await findImages(db, req);
    // Remplissage à la demande : ce qui manque à l'écran est cherché tout de suite.
    let missing = await findMissing(db, req, found, PER_REQUEST);
    if (missing.tracks.length + missing.artists.length > 0) {
      const { rateLimited } = await fillMissing(
        { db, getToken: cachedAppToken },
        missing,
        BUDGET_MS,
      ).catch((e: unknown) => {
        // Images facultatives : on renvoie ce qu'on a (token indisponible, Spotify en panne…).
        console.warn("Images à la demande impossibles", e);
        return { rateLimited: true };
      });
      found = await findImages(db, req);
      missing = rateLimited ? { tracks: [], artists: [] } : await findMissing(db, req, found, 1);
    }
    // `pending` : il reste des images à chercher, la page redemandera dans un instant.
    return Response.json({ ...found, pending: missing.tracks.length + missing.artists.length > 0 });
  } catch (e) {
    const error = toUserError(e);
    return Response.json({ error }, { status: httpStatusFor(error.kind) });
  }
}
