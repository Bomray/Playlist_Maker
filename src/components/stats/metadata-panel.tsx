"use client";
// Featurings et pochettes en cours d'analyse (par Deezer, en tâche de fond) : avancement, et
// stats mises à jour au fil de l'eau sans retélécharger l'historique.
import { useEffect, useRef, useState } from "react";
import { ProgressBar } from "@/components/layout/progress-bar";
import type { MetadataProgress } from "@/lib/db/metadata-progress";
import { formatInt } from "./format";

const POLL_MS = 5_000;
/** Mise à jour des stats au plus toutes les 15 s pendant l'analyse. */
const REFRESH_MS = 15_000;

type Progress = MetadataProgress & { running: boolean };

export function MetadataPanel({ onRefresh }: { onRefresh: () => Promise<number> }) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const lastRefresh = useRef(0);
  const refresh = useRef(onRefresh);
  useEffect(() => {
    refresh.current = onRefresh;
  });

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let started = false;
    const poll = async () => {
      const res = await fetch("/api/stats/metadata", { cache: "no-store" }).catch(() => null);
      const p = res?.ok ? ((await res.json()) as Progress) : null;
      if (!alive || !p) return;
      setProgress(p);
      const remaining = p.done < p.total;
      // Rien en cours alors qu'il reste des titres : on lance l'analyse (une fois).
      if (remaining && !p.running && !started) {
        started = true;
        await fetch("/api/stats/metadata", { method: "POST" }).catch(() => null);
      }
      const now = Date.now();
      if (now - lastRefresh.current > REFRESH_MS || !remaining) {
        lastRefresh.current = now;
        void refresh.current();
      }
      if (remaining && (p.running || !started || now - lastRefresh.current < 60_000))
        timer = setTimeout(poll, POLL_MS);
    };
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);

  if (!progress || progress.done >= progress.total) return null;
  const share = Math.round(progress.timeShare * 100);
  return (
    <section
      aria-label="Analyse des featurings"
      className="glass flex flex-col gap-2 rounded-3xl p-4 text-sm"
    >
      <p className="font-medium">
        Analyse des featurings et pochettes : tes titres les plus écoutés d&apos;abord, les stats se
        mettent à jour toutes seules.
      </p>
      <ProgressBar max={progress.total} value={progress.done} label="Analyse des featurings" />
      <p aria-live="polite" className="text-muted-foreground">
        {formatInt(progress.done)} / {formatInt(progress.total)} titres analysés · {share} % de ton
        temps d&apos;écoute
      </p>
    </section>
  );
}
