// POST /api/social/visibility { visible } : apparaître (ou non) dans le classement et sur les
// profils. À l'activation, nom et photo sont relus sur Spotify pour être à jour.
import { z } from "zod";
import { ProviderError } from "@/core/errors";
import { getDb } from "@/lib/db";
import { setPublicProfile } from "@/lib/db/leaderboard";
import { updateProfile } from "@/lib/db/users";
import { httpStatusFor, toUserError } from "@/lib/user-error";
import { fetchProfile, getValidAccessToken } from "@/providers/spotify/account";
import { accountDeps, requireUserId } from "@/providers/spotify/session";

const BodySchema = z.object({ visible: z.boolean() });

export async function POST(request: Request): Promise<Response> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Content-Type application/json attendu" }, { status: 415 });
  }
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: "Corps attendu : { visible: boolean }" }, { status: 400 });
  try {
    const userId = await requireUserId();
    const db = getDb();
    await setPublicProfile(db, userId, parsed.data.visible);
    if (parsed.data.visible) {
      try {
        const profile = await fetchProfile(await getValidAccessToken(accountDeps(), userId));
        await updateProfile(db, userId, profile);
      } catch (e) {
        // Photo facultative : le classement fonctionne avec l'ancien nom et sans photo.
        if (!(e instanceof ProviderError)) throw e;
        console.warn("Profil Spotify non relu", e.message);
      }
    }
    return Response.json({ visible: parsed.data.visible });
  } catch (e) {
    const error = toUserError(e);
    return Response.json({ error }, { status: httpStatusFor(error.kind) });
  }
}
