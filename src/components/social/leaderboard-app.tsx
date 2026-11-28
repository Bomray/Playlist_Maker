"use client";
// Classement entre inscrits : période (mêmes choix que la page Stats), tri par temps d'écoute
// ou par écoutes, et indicateurs quand la comparaison n'est pas tout à fait juste.
import { useEffect, useMemo, useState } from "react";
import { type Period, periodBounds, periodLabel } from "@/core/stats";
import { durationValue, unitLabel } from "@/components/stats/duration";
import { formatInt } from "@/components/stats/format";
import { PeriodPicker } from "@/components/stats/period-picker";
import { Segmented } from "@/components/stats/segmented";
import { DurationToggle, useDurationUnit } from "@/components/stats/use-duration-unit";
import { workerCache } from "@/components/stats/worker-cache";
import { Avatar } from "./avatar";
import { VisibilityCard } from "./visibility-card";

interface Entry {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
  msPlayed: number;
  plays: number;
  partial: boolean;
  estimatedShare: number;
  me: boolean;
}

type Data =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "hidden" }
  | { status: "ready"; entries: Entry[]; years: number[] };

const METRICS = [
  { value: "msPlayed", label: "Temps" },
  { value: "plays", label: "Écoutes" },
] as const;
type Metric = (typeof METRICS)[number]["value"];

const MEDALS = ["🥇", "🥈", "🥉"];
/** Au-delà de cette part de durées estimées, on le signale. */
const ESTIMATED_NOTICE = 0.2;

export function LeaderboardApp() {
  const [unit] = useDurationUnit();
  // Même période que la page Stats quand on vient de là.
  const [period, setPeriod] = useState<Period>(workerCache.period);
  const [metric, setMetric] = useState<Metric>("msPlayed");
  const [data, setData] = useState<Data>({ status: "loading" });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    const { from, to } = periodBounds(period);
    const params = new URLSearchParams();
    if (from !== undefined) params.set("from", String(from));
    if (to !== undefined) params.set("to", String(to));
    fetch(`/api/social/leaderboard?${params}`, { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as
          { visible: false } | { visible: true; entries: Entry[]; years: number[] } | null;
        if (!alive) return;
        if (!res.ok || !body)
          setData({ status: "error", message: `Erreur du serveur (HTTP ${res.status})` });
        else if (!body.visible) setData({ status: "hidden" });
        else setData({ status: "ready", entries: body.entries, years: body.years });
      })
      .catch(() => alive && setData({ status: "error", message: "Connexion au serveur perdue." }));
    return () => {
      alive = false;
    };
  }, [period, version]);

  const sorted = useMemo(
    () =>
      data.status === "ready"
        ? [...data.entries].sort((a, b) => b[metric] - a[metric] || b.msPlayed - a.msPlayed)
        : [],
    [data, metric],
  );

  /** Après un changement de visibilité, on relit le classement (ou l'invitation). */
  const changeVisibility = () => {
    setData({ status: "loading" });
    setVersion((v) => v + 1);
  };

  if (data.status === "loading")
    return <p className="text-sm text-muted-foreground">Chargement…</p>;
  if (data.status === "error")
    return (
      <p role="alert" className="glass rounded-2xl border-destructive/60 p-4 text-sm">
        {data.message}
      </p>
    );
  if (data.status === "hidden")
    return <VisibilityCard visible={false} onChange={changeVisibility} />;

  const top = Math.max(1, ...sorted.map((e) => e[metric]));
  return (
    <div className="flex flex-col gap-6">
      <PeriodPicker
        period={period}
        years={data.years}
        onChange={(p) => {
          workerCache.period = p;
          setPeriod(p);
        }}
      />
      <section
        aria-labelledby="board-title"
        className="glass flex flex-col gap-4 rounded-3xl p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="board-title" className="font-heading text-2xl font-bold">
            Classement <span className="text-muted-foreground">{periodLabel(period)}</span>
          </h2>
          <div className="flex flex-wrap gap-2">
            <Segmented label="Classer par" value={metric} options={METRICS} onChange={setMetric} />
            {metric === "msPlayed" && <DurationToggle />}
          </div>
        </div>
        <ol className="flex flex-col gap-2">
          {sorted.map((e, i) => {
            const name = e.displayName ?? "Utilisateur Spotify";
            return (
              <li
                key={e.userId}
                className={`flex items-center gap-3 rounded-2xl p-2 sm:gap-4 sm:p-3 ${e.me ? "bg-primary/10 ring-1 ring-primary/40" : ""}`}
              >
                <span className="w-8 shrink-0 text-center font-heading text-xl font-bold tabular-nums">
                  {MEDALS[i] ?? i + 1}
                </span>
                <Avatar name={name} url={e.avatarUrl} />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-semibold break-words">{name}</span>
                      {e.me && (
                        <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
                          toi
                        </span>
                      )}
                    </span>
                    <span className="text-right tabular-nums">
                      <span className="font-heading text-xl font-bold">
                        {metric === "plays" ? formatInt(e.plays) : durationValue(e.msPlayed, unit)}
                      </span>{" "}
                      <span className="text-sm text-muted-foreground">
                        {metric === "plays"
                          ? `écoute${e.plays > 1 ? "s" : ""}`
                          : unitLabel(e.msPlayed, unit)}
                      </span>
                    </span>
                  </div>
                  <div aria-hidden className="h-1.5 rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-viz-series"
                      style={{ width: `${(e[metric] / top) * 100}%` }}
                    />
                  </div>
                  {(e.partial || e.estimatedShare >= ESTIMATED_NOTICE) && (
                    <p className="text-sm text-muted-foreground">
                      {e.partial
                        ? "Historique partiel : pas encore d'export importé, seules les écoutes relevées depuis l'inscription comptent."
                        : `Durées estimées pour ${Math.round(e.estimatedShare * 100)} % du temps (relevés automatiques : durée du morceau).`}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        {sorted.length === 1 && (
          <p className="text-sm text-muted-foreground">
            Tu es seul pour l&apos;instant : les autres inscrits apparaîtront ici quand ils auront
            activé le classement.
          </p>
        )}
      </section>
      <VisibilityCard visible onChange={changeVisibility} />
    </div>
  );
}
