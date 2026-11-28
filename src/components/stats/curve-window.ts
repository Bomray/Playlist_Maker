// Fenêtre visible de la courbe d'évolution (zoom et déplacement), en indices de points.
export interface CurveWindow {
  start: number;
  /** Inclus. */
  end: number;
}

/** Au plus près : une semaine de jours, ou 7 semaines, ou 7 mois. */
export const MIN_POINTS = 7;

export const fullWindow = (n: number): CurveWindow => ({ start: 0, end: Math.max(0, n - 1) });

function clampWindow(start: number, size: number, n: number): CurveWindow {
  const s = Math.min(Math.max(0, Math.round(start)), Math.max(0, n - size));
  return { start: s, end: Math.min(n - 1, s + size - 1) };
}

/**
 * Zoom d'un facteur (< 1 rapproche, > 1 éloigne) autour d'un point d'ancrage, donné par sa
 * position dans la fenêtre (0 = bord gauche, 1 = bord droit) : ce point reste sous le doigt.
 */
export function zoomWindow(w: CurveWindow, n: number, factor: number, anchor = 0.5): CurveWindow {
  const size = w.end - w.start + 1;
  const next = Math.min(n, Math.max(Math.min(MIN_POINTS, n), Math.round(size * factor)));
  const pivot = w.start + anchor * (size - 1);
  return clampWindow(pivot - anchor * (next - 1), next, n);
}

/** Déplace la fenêtre de `delta` points (négatif : vers le passé), sans sortir des données. */
export function panWindow(w: CurveWindow, n: number, delta: number): CurveWindow {
  return clampWindow(w.start + delta, w.end - w.start + 1, n);
}

export const isZoomed = (w: CurveWindow, n: number) => w.start > 0 || w.end < n - 1;
