// Token de l'application gardé en mémoire tant qu'il est valable (une heure) : une instance
// du serveur ne le redemande pas à chaque requête d'images.
import "server-only";
import { appToken } from "./auth";
import { spotifyAuthConfig } from "./session";

let cached: { accessToken: string; expiresAt: number } | null = null;

export async function cachedAppToken(): Promise<string> {
  if (!cached || cached.expiresAt - Date.now() < 60_000)
    cached = await appToken(spotifyAuthConfig());
  return cached.accessToken;
}
