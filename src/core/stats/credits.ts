// Artistes crédités pour une écoute, comme stats.fm : l'artiste principal et ses featurings.
// L'export Spotify ne donne que l'artiste principal ; les autres viennent de la liste complète
// (quand on la connaît) ou, à défaut, des mentions du titre (« (feat. X) », « (with Y) »).
import type { Play } from "./parse";

const FEAT = /[([]\s*(?:feat\.?|ft\.?|featuring|with|avec)\s+([^)\]]+)[)\]]/gi;
const SEPARATORS = /\s*(?:,|\s&\s|\set\s|\sx\s|\s\+\s)\s*/i;

/**
 * Noms cités en featuring dans un titre. Un groupe comme « Bigflo & Oli » ne doit pas être
 * coupé en deux : un morceau de mention n'est gardé que s'il est connu comme artiste
 * principal (`known`), sauf si la mention entière l'est déjà.
 */
export function featuredFromTitle(title: string, known: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const match of title.matchAll(FEAT)) {
    const group = match[1]!.trim();
    if (known.has(group)) {
      out.push(group);
      continue;
    }
    const parts = group.split(SEPARATORS).filter(Boolean);
    // Un seul nom : on le garde même inconnu (artiste qui n'apparaît qu'en featuring).
    if (parts.length === 1) out.push(parts[0]!);
    else for (const part of parts) if (known.has(part)) out.push(part);
  }
  return out;
}

/** Artistes crédités pour une écoute de musique, l'artiste principal en premier, sans doublon. */
export function creditedArtists(p: Play, known: ReadonlySet<string>): string[] {
  const names = p.artists?.length
    ? [p.artist, ...p.artists]
    : [p.artist, ...featuredFromTitle(p.title, known)];
  return [...new Set(names)];
}

/** Artistes principaux de l'historique (pour reconnaître les noms cités dans les titres). */
export function knownArtists(plays: readonly Play[]): Set<string> {
  const known = new Set<string>();
  for (const p of plays) if (p.kind === "music") known.add(p.artist);
  return known;
}
