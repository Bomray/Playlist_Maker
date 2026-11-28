"use client";
// Suivi d'un import en tâche de fond : le serveur enregistre l'export envoyé, même page
// fermée. Affiché tant que l'import tourne, puis son résultat (s'il s'est terminé sous nos yeux).
import { useEffect, useState } from "react";
import { ProgressBar } from "@/components/layout/progress-bar";
import { Button } from "@/components/ui/button";
import type { ImportJob } from "@/lib/db/import-jobs";
import { formatInt } from "./format";

const POLL_MS = 3_000;
const active = (j: ImportJob | null) => j?.status === "receiving" || j?.status === "processing";

interface Props {
  /** Change quand un import vient d'être lancé depuis cette page : le suivi repart. */
  watch: string | null;
  /** Bouton « Voir mon historique » une fois l'import terminé. */
  onShowAccount: () => void;
}

export function ImportJobPanel({ watch, onShowAccount }: Props) {
  const [job, setJob] = useState<ImportJob | null>(null);
  // Résultat affiché seulement pour un import vu en cours (pas un import fini il y a 3 jours).
  const [seenActive, setSeenActive] = useState(false);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const res = await fetch("/api/stats/import-jobs", { cache: "no-store" }).catch(() => null);
      const body = res?.ok ? ((await res.json()) as { job: ImportJob | null }) : null;
      if (!alive) return;
      const next = body?.job ?? null;
      setJob(next);
      if (active(next)) {
        setSeenActive(true);
        timer = setTimeout(poll, POLL_MS);
      }
    };
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [watch]);

  if (!job || (!active(job) && !seenActive && job.id !== watch)) return null;

  return (
    <section
      aria-label="Enregistrement de l'export"
      className="glass flex flex-col items-start gap-2 rounded-3xl p-4 text-sm"
    >
      {active(job) ? (
        <>
          <p className="font-medium">
            Le serveur enregistre ton export : tu peux fermer la page, il continue sans toi.
          </p>
          <ProgressBar max={job.total} value={job.done} label="Enregistrement de l'export" />
          <p aria-live="polite" className="text-muted-foreground">
            {formatInt(job.done)} / {formatInt(job.total)} écoutes enregistrées
          </p>
        </>
      ) : job.status === "done" ? (
        <>
          <p aria-live="polite">
            ✓ Export enregistré : <strong>{formatInt(job.inserted)} nouvelles</strong> écoutes
            {job.inserted < job.total
              ? ` sur ${formatInt(job.total)} (les autres l'étaient déjà)`
              : ""}
            .
          </p>
          <Button size="sm" variant="outline" onClick={onShowAccount}>
            Voir mon historique enregistré
          </Button>
        </>
      ) : (
        <p role="alert" className="text-destructive">
          {job.error ?? "L'enregistrement a échoué. Réessaie."}
        </p>
      )}
    </section>
  );
}
