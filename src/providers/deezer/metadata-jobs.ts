// Recherches de métadonnées à exécuter (morceau : artistes et pochette ; artiste : photo ;
// album : pochette) et leur exécution en parallèle, partagées par la tâche horaire, le
// remplissage à la demande et le remplissage après un import.
import { ProviderError } from "@/core/errors";
import {
  type ArtistToFill,
  saveAlbumImage,
  saveArtist,
  saveTrackImage,
  type TrackToFill,
} from "@/lib/db/images";
import type { Db } from "@/lib/db/types";
import { type Clock, systemClock } from "@/lib/rate-limit";
import type { MetadataSource } from "./metadata";

export type ImageJob = () => Promise<void>;

/** Chaque résultat est enregistré, même vide : on ne cherche pas deux fois la même chose. */
export const trackJob =
  (db: Db, s: MetadataSource, t: TrackToFill): ImageJob =>
  async () => {
    const found = await s.track(t);
    // Introuvable : liste d'artistes vide (« cherché, inconnu ») pour ne pas recommencer.
    await saveTrackImage(db, t, found ?? { imageUrl: null, artistSpotifyId: null, artists: [] });
  };

export const artistJob =
  (db: Db, s: MetadataSource, a: ArtistToFill): ImageJob =>
  async () => {
    await saveArtist(db, a.name, await s.artist(a));
  };

export const albumJob =
  (db: Db, s: MetadataSource, artist: string, album: string): ImageJob =>
  async () => {
    await saveAlbumImage(db, artist, album, await s.album(artist, album));
  };

export interface JobsResult {
  done: number;
  /** Arrêt : Deezer limite le débit malgré les nouvelles tentatives (on reprendra plus tard). */
  blocked: boolean;
  failed: number;
}

/** Exécute les recherches à `parallel` à la fois jusqu'à `deadline` ou un blocage. */
export async function runImageJobs(
  jobs: ImageJob[],
  {
    parallel,
    deadline,
    clock = systemClock,
  }: { parallel: number; deadline: number; clock?: Clock },
): Promise<JobsResult> {
  const result: JobsResult = { done: 0, blocked: false, failed: 0 };
  const queue = [...jobs];
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      if (result.blocked || clock.now() >= deadline) return;
      try {
        await job();
        result.done++;
      } catch (e) {
        if (e instanceof ProviderError && e.kind === "rate_limited") result.blocked = true;
        else if (e instanceof ProviderError) {
          // Erreur ponctuelle (réponse inattendue, panne) : l'entrée sera retentée plus tard.
          console.warn("Recherche d'image :", e.message);
          result.failed++;
        } else throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: parallel }, worker));
  return result;
}

/** Alterne deux listes : titres et artistes apparaissent ensemble à l'écran. */
export function interleave<T>(...lists: T[][]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(...lists.map((l) => l.length)); i++)
    for (const l of lists) if (l[i] !== undefined) out.push(l[i]!);
  return out;
}
