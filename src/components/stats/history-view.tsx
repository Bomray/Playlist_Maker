"use client";
// Historique : volets Année (la plus récente d'abord) → Mois (janvier à décembre) → Jour (1er au dernier) ; un jour ouvert montre
// ses écoutes, de la plus récente à la plus ancienne. Les écoutes d'un jour sont demandées
// au worker à l'ouverture du volet (des centaines de milliers d'écoutes au total).
import { ChevronRight } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  type HistoryDay,
  type HistoryYear,
  type Period,
  type Play,
  parseDayKey,
  periodLabel,
  type TopEntry,
} from "@/core/stats";
import { formatDuration } from "./duration";
import { formatInt } from "./format";
import { type ImageSources, ImagesProvider } from "./images";
import { entrySelection, SelectionLink } from "./selection-link";
import { Thumb } from "./top-list";
import { DurationToggle, useDurationUnit } from "./use-duration-unit";

const monthFmt = new Intl.DateTimeFormat("fr-FR", { month: "long" });
const dayFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const timeFmt = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, word: string) => `${formatInt(n)} ${word}${n > 1 ? "s" : ""}`;

/** Une écoute vue comme une entrée de top (vignette, lien vers la page du titre). */
const asEntry = (p: Play): TopEntry => ({
  key: p.uri ?? `${p.artist}\u0000${p.title}`,
  label: p.title,
  sublabel: p.artist,
  plays: 1,
  msPlayed: p.msPlayed,
});

/** « 3:25 » : temps réellement écouté. */
const clock = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function Fold({
  title,
  meta,
  open,
  onToggle,
  level,
  children,
}: {
  title: string;
  meta: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  level: 0 | 1 | 2;
  children: ReactNode;
}) {
  const size = ["text-xl font-heading font-bold", "text-lg font-semibold", "text-base font-medium"];
  return (
    <details
      open={open}
      onToggle={(e) => onToggle(e.currentTarget.open)}
      className={level === 0 ? "glass rounded-3xl p-2 sm:p-3" : "rounded-2xl"}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-2xl px-3 py-2.5 hover:bg-accent/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className={`size-5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
          aria-hidden
        />
        <span className={size[level]}>{title}</span>
        <span className="ml-auto text-right text-sm whitespace-nowrap text-muted-foreground tabular-nums">
          {meta}
        </span>
      </summary>
      <div className={level === 2 ? "pb-2 sm:px-1" : "pl-1 sm:pl-5"}>{open && children}</div>
    </details>
  );
}

function DayList({ plays }: { plays: Play[] | undefined }) {
  if (!plays) return <p className="px-3 py-2 text-sm text-muted-foreground">Chargement…</p>;
  return (
    <ol className="flex flex-col gap-1">
      {plays.map((p, i) => {
        const entry = asEntry(p);
        const short = p.msPlayed < 30_000;
        return (
          <li
            key={`${p.endedAt}-${i}`}
            className={`flex items-center gap-3 rounded-2xl px-2 py-1.5 hover:bg-accent/40 ${short ? "opacity-60" : ""}`}
          >
            <time
              dateTime={new Date(p.endedAt).toISOString()}
              className="w-12 shrink-0 text-sm text-muted-foreground tabular-nums"
            >
              {timeFmt.format(p.endedAt)}
            </time>
            <Thumb entry={entry} kind="track" />
            <span className="min-w-0 flex-1 text-base break-words">
              {p.kind === "music" ? (
                <SelectionLink
                  selection={entrySelection("track", entry)}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {p.title}
                </SelectionLink>
              ) : (
                <span className="font-medium">{p.title}</span>
              )}
              <span className="block text-sm text-muted-foreground">
                {p.kind === "podcast" ? `Podcast · ${p.artist}` : p.artist}
              </span>
            </span>
            <span className="shrink-0 text-right text-sm text-muted-foreground tabular-nums">
              {clock(p.msPlayed)}
              {short && <span className="block text-xs">passé</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

interface Props {
  period: Period;
  loggedIn: boolean;
  /** Change quand les écoutes ou la période changent : l'arbre est redemandé. */
  version: unknown;
  requestHistory: () => Promise<HistoryYear[]>;
  requestDay: (day: string) => Promise<Play[]>;
}

export function HistoryView({ period, loggedIn, version, requestHistory, requestDay }: Props) {
  const [unit] = useDurationUnit();
  const [years, setYears] = useState<HistoryYear[] | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [days, setDays] = useState<Record<string, Play[]>>({});

  useEffect(() => {
    let alive = true;
    requestHistory().then((y) => {
      if (!alive) return;
      setYears(y);
      // Le plus récent ouvert d'emblée : année, puis dernier mois et dernier jour de la liste.
      const latest = y[0]?.months.at(-1);
      setOpen(new Set(latest ? [y[0]!.key, latest.key, latest.days.at(-1)!.key] : []));
    });
    return () => {
      alive = false;
    };
  }, [version, requestHistory]);

  // Écoutes des jours ouverts, demandées une fois chacun.
  useEffect(() => {
    for (const key of open) {
      if (key.length !== 10 || days[key]) continue;
      requestDay(key).then((plays) => setDays((d) => ({ ...d, [key]: plays })));
    }
  }, [open, days, requestDay]);

  const toggle = (key: string, isOpen: boolean) =>
    setOpen((s) => {
      if (s.has(key) === isOpen) return s;
      const next = new Set(s);
      if (isOpen) next.add(key);
      else next.delete(key);
      return next;
    });

  const sources = useMemo<ImageSources>(() => {
    const unique = new Map<string, TopEntry>();
    for (const list of Object.values(days))
      for (const p of list) if (p.kind === "music") unique.set(asEntry(p).key, asEntry(p));
    return { topTracks: [...unique.values()], topArtists: [], topAlbums: [] };
  }, [days]);

  const meta = (n: { plays: number; msPlayed: number }) =>
    `${plural(n.plays, "lecture")} · ${formatDuration(n.msPlayed, unit)}`;
  const dayTitle = (d: HistoryDay) => capitalize(dayFmt.format(parseDayKey(d.key) ?? new Date()));

  return (
    <section aria-labelledby="history-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="history-title" className="font-heading text-2xl font-bold">
          Historique <span className="text-muted-foreground">{periodLabel(period)}</span>
        </h2>
        <DurationToggle />
      </div>
      {years === null ? (
        <p className="text-sm text-muted-foreground">Chargement…</p>
      ) : years.length === 0 ? (
        <p className="glass rounded-3xl p-6 text-sm text-muted-foreground">
          Aucune écoute {periodLabel(period)}.
        </p>
      ) : (
        <ImagesProvider stats={sources} enabled={loggedIn}>
          {years.map((y) => (
            <Fold
              key={y.key}
              title={y.key}
              meta={meta(y)}
              level={0}
              open={open.has(y.key)}
              onToggle={(o) => toggle(y.key, o)}
            >
              {y.months.map((m) => (
                <Fold
                  key={m.key}
                  title={capitalize(monthFmt.format(parseDayKey(`${m.key}-01`) ?? new Date()))}
                  meta={meta(m)}
                  level={1}
                  open={open.has(m.key)}
                  onToggle={(o) => toggle(m.key, o)}
                >
                  {m.days.map((d) => (
                    <Fold
                      key={d.key}
                      title={dayTitle(d)}
                      meta={meta(d)}
                      level={2}
                      open={open.has(d.key)}
                      onToggle={(o) => toggle(d.key, o)}
                    >
                      <DayList plays={days[d.key]} />
                    </Fold>
                  ))}
                </Fold>
              ))}
            </Fold>
          ))}
        </ImagesProvider>
      )}
    </section>
  );
}
