// Protocole du flux de conversion (POST /api/convert) : une ligne JSON par événement
// (NDJSON). Partagé entre le Route Handler (écriture) et le navigateur (lecture).
import type { ConversionReport } from "@/core/convert";
import type { MatchStatus } from "@/core/matching";
import { ndjsonLine, readNdjson } from "./ndjson";
import type { UserError } from "./user-error";

/** Aperçu d'un titre source, pour les pochettes de la progression. */
export interface TrackPreview {
  title: string;
  artist: string;
  artworkUrl?: string;
}

/** Résultat d'un titre traité : statut et pochette Spotify trouvée. */
export interface ProgressItem {
  status: MatchStatus;
  artworkUrl?: string;
}

export type ConversionEvent =
  /** Playlist source lue : nom, nombre de titres et aperçu de chacun. */
  | { type: "playlist"; name: string; source: string; total: number; tracks?: TrackPreview[] }
  /** Titre traité (le `done`-ième). */
  | { type: "progress"; done: number; total: number; item?: ProgressItem }
  /** Fin : rapport complet, prêt pour le récapitulatif. */
  | { type: "done"; report: ConversionReport }
  /** Échec : la conversion s'arrête. */
  | { type: "error"; error: UserError };

// Le flux vient de notre propre serveur : on vérifie la forme de l'enveloppe sans re-valider
// tout le rapport, déjà construit par `core/convert`. Vérification écrite à la main plutôt
// qu'avec Zod : la page de conversion n'a ainsi pas à télécharger Zod (~30 Ko compressés).
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isNum = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const STATUSES = new Set(["found", "uncertain", "not_found", "manual"]);

function invalid(v: unknown): never {
  throw new Error(`Événement de conversion inattendu : ${JSON.stringify(v)?.slice(0, 200)}`);
}

export function parseConversionEvent(v: unknown): ConversionEvent {
  if (!isObject(v)) invalid(v);
  switch (v.type) {
    case "playlist":
      if (typeof v.name !== "string" || typeof v.source !== "string" || !isNum(v.total)) invalid(v);
      if (v.tracks !== undefined && !Array.isArray(v.tracks)) invalid(v);
      return v as ConversionEvent;
    case "progress": {
      if (!isNum(v.done) || !isNum(v.total)) invalid(v);
      const item = v.item;
      if (item !== undefined && (!isObject(item) || !STATUSES.has(item.status as string)))
        invalid(v);
      return v as ConversionEvent;
    }
    case "done":
      if (!isObject(v.report)) invalid(v);
      return v as ConversionEvent;
    case "error": {
      const e = v.error;
      if (!isObject(e) || typeof e.kind !== "string" || typeof e.message !== "string") invalid(v);
      return v as ConversionEvent;
    }
    default:
      return invalid(v);
  }
}

export { NDJSON_CONTENT_TYPE } from "./ndjson";

export function encodeEvent(event: ConversionEvent): string {
  return ndjsonLine(event);
}

/** Lit un flux NDJSON et renvoie les événements au fur et à mesure qu'ils arrivent. */
export function readConversionEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ConversionEvent> {
  return readNdjson(body, parseConversionEvent);
}
