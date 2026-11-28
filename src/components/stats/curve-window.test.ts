import { describe, expect, it } from "vitest";
import { fullWindow, isZoomed, panWindow, zoomWindow } from "./curve-window";

describe("fenêtre de la courbe", () => {
  it("zoom autour du centre, puis retour à l'ensemble", () => {
    const all = fullWindow(100);
    const zoomed = zoomWindow(all, 100, 0.5);
    expect(zoomed.end - zoomed.start + 1).toBe(50);
    expect(zoomed.start).toBe(25);
    expect(isZoomed(zoomed, 100)).toBe(true);
    expect(zoomWindow(zoomed, 100, 4)).toEqual(all);
  });

  it("le point sous le doigt reste en place", () => {
    // Ancre au bord droit : la fin de la fenêtre ne bouge pas.
    expect(zoomWindow(fullWindow(100), 100, 0.5, 1)).toEqual({ start: 50, end: 99 });
    expect(zoomWindow(fullWindow(100), 100, 0.5, 0)).toEqual({ start: 0, end: 49 });
  });

  it("jamais moins de 7 points ni hors des données", () => {
    expect(zoomWindow({ start: 10, end: 19 }, 100, 0.1)).toEqual({ start: 12, end: 18 });
    expect(zoomWindow(fullWindow(5), 5, 0.1)).toEqual({ start: 0, end: 4 });
    expect(panWindow({ start: 10, end: 19 }, 100, -50)).toEqual({ start: 0, end: 9 });
    expect(panWindow({ start: 10, end: 19 }, 100, 500)).toEqual({ start: 90, end: 99 });
  });
});
