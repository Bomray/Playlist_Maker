"use client";
// Défilement horizontal sans barre : un fondu sur le bord qui cache encore du contenu suffit
// à montrer qu'on peut faire glisser (classes `fade-left` / `fade-right` de globals.css).
import { useCallback, useEffect, useRef, useState } from "react";

export function useScrollFade<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [update]);

  const className = [
    "no-scrollbar",
    edges.left && edges.right
      ? "fade-both"
      : edges.left
        ? "fade-left"
        : edges.right
          ? "fade-right"
          : "",
  ].join(" ");
  return [ref, className] as const;
}
