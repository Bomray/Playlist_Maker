"use client";
// Courbe d'évolution du temps d'écoute : ligne lissée, aire en dégradé, pic signalé.
// Lecture : survol, doigt ou flèches du clavier. Zoom : boutons, pincement (téléphone),
// Ctrl + molette ou pincement du pavé tactile (ordinateur) ; la barre en dessous déplace la vue.
import { Minus, Plus, Maximize2 } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useId, useRef, useState } from "react";
import { parseDayKey, type Point, type Step } from "@/core/stats";
import { smoothPath } from "./curve-path";
import { type CurveWindow, fullWindow, isZoomed, panWindow, zoomWindow } from "./curve-window";
import { formatDuration, type DurationUnit } from "./duration";
import { formatInt } from "./format";

const W = 1000;
const H = 200;
const PAD_TOP = 24;

const dayFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const dayYearFmt = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const monthFmt = new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric" });

export function pointLabel(key: string, step: Step, withYear = true): string {
  const d = parseDayKey(key);
  if (!d) return key;
  if (step === "month") return monthFmt.format(d);
  const day = (withYear ? dayYearFmt : dayFmt).format(d);
  return step === "week" ? `sem. du ${day}` : day;
}

const BUTTON =
  "grid size-9 place-items-center rounded-full bg-muted text-foreground transition-colors hover:bg-accent disabled:opacity-40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none";

interface Props {
  points: Point[];
  step: Step;
  unit: DurationUnit;
}

export function EvolutionCurve({ points: all, step, unit }: Props) {
  const gradient = useId().replace(/:/g, "");
  const n = all.length;
  const [win, setWin] = useState<CurveWindow>(() => fullWindow(n));
  const [active, setActive] = useState<number | null>(null);
  const area = useRef<HTMLDivElement>(null);
  // Doigts posés (identifiant → abscisse) et pincement en cours.
  const pointers = useRef(new Map<number, number>());
  const pinch = useRef<{ dist: number; win: CurveWindow; anchor: number } | null>(null);

  // Ctrl + molette (et pincement du pavé tactile, vu comme tel) : écouteur non passif pour
  // empêcher le zoom de la page, ce que React ne permet pas avec onWheel.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const anchor = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      setWin((w) => zoomWindow(w, n, e.deltaY > 0 ? 1.25 : 0.8, anchor));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [n]);

  if (n === 0) return null;
  const points = all.slice(win.start, win.end + 1);
  const m = points.length;
  const max = Math.max(1, ...points.map((p) => p.msPlayed));
  const xy = points.map((p, i) => ({
    x: m === 1 ? W / 2 : (i / (m - 1)) * W,
    y: H - (p.msPlayed / max) * (H - PAD_TOP),
  }));
  const line = smoothPath(xy);
  const fill = `${line}L${xy[m - 1]!.x},${H}L${xy[0]!.x},${H}Z`;
  const peakIndex = points.reduce((b, p, i) => (p.msPlayed > points[b]!.msPlayed ? i : b), 0);
  const shown = Math.min(active ?? peakIndex, m - 1);
  const at = (i: number) => ({ left: `${(xy[i]!.x / W) * 100}%`, top: `${(xy[i]!.y / H) * 100}%` });
  const zoomed = isZoomed(win, n);

  const ratio = (clientX: number) => {
    const rect = area.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  };
  const zoom = (factor: number) =>
    setWin((w) => zoomWindow(w, n, factor, active === null ? 0.5 : active / Math.max(1, m - 1)));

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.set(e.pointerId, e.clientX);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [number, number];
      pinch.current = { dist: Math.max(1, Math.abs(a - b)), win, anchor: ratio((a + b) / 2) };
    }
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, e.clientX);
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [number, number];
      const { dist, win: start, anchor } = pinch.current;
      setWin(zoomWindow(start, n, dist / Math.max(1, Math.abs(a - b)), anchor));
      return;
    }
    setActive(Math.round(ratio(e.clientX) * (m - 1)));
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "+" || e.key === "=") return zoom(0.5);
    if (e.key === "-") return zoom(2);
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, Home: -m, End: m };
    const move = moves[e.key];
    if (move === undefined) return;
    e.preventDefault();
    setActive((i) => Math.min(m - 1, Math.max(0, (i ?? peakIndex) + move)));
  };

  const p = points[shown]!;
  const first = points[0]!.key;
  const last = points[m - 1]!.key;
  // L'année sur l'axe dès que la vue couvre plusieurs années ou une autre que l'actuelle.
  const withYear =
    first.slice(0, 4) !== last.slice(0, 4) ||
    first.slice(0, 4) !== String(new Date().getFullYear());

  return (
    <div className="flex flex-col gap-2">
      {/* Lecture du point survolé (ou du pic) : ligne fixe, elle ne déborde jamais de l'écran. */}
      <p aria-live="polite" className="min-h-5 text-sm">
        <span className="text-muted-foreground">{active === null ? "Pic · " : ""}</span>
        {pointLabel(p.key, step)} ·{" "}
        <span className="font-semibold">{formatDuration(p.msPlayed, unit)}</span> ·{" "}
        {formatInt(p.plays)} écoute{p.plays > 1 ? "s" : ""}
      </p>
      <div
        ref={area}
        role="img"
        tabIndex={0}
        aria-label={`Courbe du temps d'écoute du ${pointLabel(first, step)} au ${pointLabel(last, step)}. Pic ${pointLabel(points[peakIndex]!.key, step)} : ${formatDuration(points[peakIndex]!.msPlayed, unit)}. Flèches pour parcourir, plus et moins pour zoomer.`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={(e) => {
          onUp(e);
          if (e.pointerType === "mouse") setActive(null);
        }}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
        className="relative h-44 touch-pan-y rounded-lg outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-52"
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="curve-reveal absolute inset-0 size-full overflow-visible"
          aria-hidden
        >
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--viz-series)" stopOpacity="0.35" />
              <stop offset="1" stopColor="var(--viz-series)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((f) => (
            <line
              key={f}
              x1="0"
              x2={W}
              y1={H - f * (H - PAD_TOP)}
              y2={H - f * (H - PAD_TOP)}
              stroke="var(--border)"
              strokeDasharray="4 6"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path d={fill} fill={`url(#${gradient})`} />
          <path
            d={line}
            fill="none"
            stroke="var(--viz-series)"
            strokeWidth="2.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          {active !== null && (
            <line
              x1={xy[shown]!.x}
              x2={xy[shown]!.x}
              y1={PAD_TOP / 2}
              y2={H}
              stroke="var(--muted-foreground)"
              strokeOpacity="0.5"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {/* Point en HTML : un cercle SVG serait déformé par preserveAspectRatio="none". */}
        <span
          aria-hidden
          className="absolute size-3 -translate-1/2 rounded-full border-2 border-background bg-viz-series shadow"
          style={at(shown)}
        />
      </div>
      <div aria-hidden className="flex justify-between gap-2 text-sm text-muted-foreground">
        <span>{pointLabel(first, step, withYear)}</span>
        {m > 2 && <span>{pointLabel(points[Math.floor((m - 1) / 2)]!.key, step, withYear)}</span>}
        <span className="text-right">{pointLabel(last, step, withYear)}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={BUTTON}
          onClick={() => zoom(2)}
          disabled={!zoomed}
          aria-label="Dézoomer"
        >
          <Minus className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          className={BUTTON}
          onClick={() => zoom(0.5)}
          disabled={m <= 7}
          aria-label="Zoomer"
        >
          <Plus className="size-4" aria-hidden />
        </button>
        {zoomed ? (
          <>
            <button
              type="button"
              className={BUTTON}
              onClick={() => setWin(fullWindow(n))}
              aria-label="Tout afficher"
            >
              <Maximize2 className="size-4" aria-hidden />
            </button>
            {/* Déplacer la vue zoomée dans le temps. */}
            <input
              type="range"
              min={0}
              max={n - m}
              value={win.start}
              onChange={(e) => setWin((w) => panWindow(w, n, Number(e.target.value) - w.start))}
              aria-label="Déplacer la période affichée"
              className="min-w-32 flex-1 accent-primary"
            />
          </>
        ) : (
          <span className="text-sm text-muted-foreground">
            Pince la courbe ou utilise + pour zoomer.
          </span>
        )}
      </div>
    </div>
  );
}
