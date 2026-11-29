// Accès au back-office : réservé aux identifiants Spotify listés dans ADMIN_SPOTIFY_IDS.
import "server-only";
import { getDb } from "./db";
import { findUserById } from "./db/users";
import { serverEnv } from "./env";

export type AdminAccess =
  | { status: "anonymous" }
  /** Connecté mais pas autorisé : on lui montre son identifiant (pour la configuration). */
  | { status: "denied"; spotifyUserId: string }
  | { status: "allowed" };

export async function adminAccess(userId: string | null): Promise<AdminAccess> {
  if (!userId) return { status: "anonymous" };
  const user = await findUserById(getDb(), userId);
  if (!user) return { status: "anonymous" };
  return serverEnv().ADMIN_SPOTIFY_IDS.includes(user.spotify_user_id)
    ? { status: "allowed" }
    : { status: "denied", spotifyUserId: user.spotify_user_id };
}
