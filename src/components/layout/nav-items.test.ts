import { describe, expect, it } from "vitest";
import { isActive, NAV_ITEMS } from "./nav-items";

const item = (label: string) => NAV_ITEMS.find((i) => i.label === label)!;
const q = (s: string) => new URLSearchParams(s);

describe("section active de la navigation", () => {
  it("Stats sur l'accueil et ses pages de détail, pas sur les tops ni l'historique", () => {
    expect(isActive(item("Stats"), "/", q(""))).toBe(true);
    expect(isActive(item("Stats"), "/", q("artiste=NF"))).toBe(true);
    expect(isActive(item("Stats"), "/", q("tops=titres"))).toBe(false);
    expect(isActive(item("Stats"), "/convertir", q(""))).toBe(false);
  });

  it("Tops et Historique d'après le paramètre d'URL", () => {
    expect(isActive(item("Tops"), "/", q("tops=albums"))).toBe(true);
    expect(isActive(item("Historique"), "/", q("historique"))).toBe(true);
    expect(isActive(item("Historique"), "/", q("tops=titres"))).toBe(false);
  });

  it("active une section sur ses sous-pages", () => {
    expect(isActive(item("Convertir"), "/convertir", q(""))).toBe(true);
    expect(isActive(item("Convertir"), "/convertir/deezer", q(""))).toBe(true);
  });
});
