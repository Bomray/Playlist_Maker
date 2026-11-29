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

/**
 * Artistes crédités, mémorisés : le calcul (expressions régulières, ensembles) n'est fait
 * qu'une fois par morceau au lieu d'une fois par écoute (~300 000).
 */
export function creditsFor(plays: readonly Play[]): (p: Play) => string[] {
  let entry = caches.get(plays);
  if (!entry)
    caches.set(
      plays,
      (entry = { known: knownArtists(plays), byTitle: new Map(), byList: new WeakMap() }),
    );
  const { known, byTitle, byList } = entry;
  return (p) => {
    if (p.artists?.length) {
      let r = byList.get(p.artists);
      if (!r || r[0] !== p.artist) byList.set(p.artists, (r = creditedArtists(p, known)));
      return r;
    }
    let titles = byTitle.get(p.artist);
    if (!titles) byTitle.set(p.artist, (titles = new Map()));
    let r = titles.get(p.title);
    if (!r) titles.set(p.title, (r = creditedArtists(p, known)));
    return r;
  };
}

/** Par historique chargé : artistes connus et crédits déjà calculés. */
const caches = new WeakMap<
  readonly Play[],
  {
    known: Set<string>;
    byTitle: Map<string, Map<string, string[]>>;
    byList: WeakMap<readonly string[], string[]>;
  }
>();
