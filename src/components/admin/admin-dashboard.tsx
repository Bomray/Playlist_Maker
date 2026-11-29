"use client";
// Back-office : chiffres de l'appli rafraîchis toutes les 30 s.
import { useEffect, useState } from "react";
import { Avatar } from "@/components/social/avatar";
import type { AdminStats } from "@/lib/db/admin-stats";
import { bytes, Card, Coverage, fmt, HourlyBars, Kpi, Table, when } from "./admin-parts";

const REFRESH_MS = 30_000;
/** Stockage du plan gratuit de Neon. */
const NEON_FREE_BYTES = 512 * 1024 ** 2;

export function AdminDashboard() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const res = await fetch("/api/admin/stats", { cache: "no-store" }).catch(() => null);
      if (!alive) return;
      if (res?.ok) {
        setStats((await res.json()) as AdminStats);
        setError(null);
      } else setError(`Chargement impossible (${res ? `HTTP ${res.status}` : "réseau"})`);
    };
    void load();
    const id = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  if (!stats) return <p className="text-sm text-muted-foreground">{error ?? "Chargement…"}</p>;
  const o = stats.overview;
  const v = (k: string) => o[k] ?? 0;
  const h = stats.hourly;

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Mis à jour à {when(stats.generatedAt)} · actualisation toutes les 30 s
        {error && <span className="text-destructive"> · {error}</span>}
      </p>

      <Card title="Vue d'ensemble">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Kpi
            label="utilisateurs"
            value={fmt(v("users"))}
            hint={`${fmt(v("collecting"))} collectent · ${fmt(v("public_profiles"))} au classement`}
          />
          <Kpi
            label="écoutes enregistrées"
            value={fmt(v("plays"))}
            hint={`${fmt(v("imported"))} importées · ${fmt(v("collected"))} relevées`}
          />
          <Kpi label="heures d'écoute" value={fmt(Math.round(v("ms_played") / 3_600_000))} />
          <Kpi
            label="relevées sur 24 h"
            value={fmt(v("collected_24h"))}
            hint={`dernier relevé ${when(o.last_collect ?? null)}`}
          />
          <Kpi
            label="titres différents"
            value={fmt(v("tracks"))}
            hint={`${fmt(v("episodes"))} épisodes de podcast`}
          />
          <Kpi label="artistes différents" value={fmt(v("artists"))} />
          <Kpi label="albums différents" value={fmt(v("albums"))} />
          <Kpi
            label="ont importé un export"
            value={fmt(v("with_import"))}
            hint={`${fmt(v("imports_running"))} import(s) en cours`}
          />
        </div>
      </Card>

      <Card title="Couverture des métadonnées (Deezer)">
        <Coverage label="Titres avec pochette" done={v("tracks_with_cover")} total={v("tracks")} />
        <Coverage
          label="Titres analysés (artistes connus)"
          done={v("tracks_analyzed")}
          total={v("tracks")}
        />
        <Coverage label="Artistes avec photo" done={v("artists_with_photo")} total={v("artists")} />
        <p className="text-sm text-muted-foreground">
          {fmt(v("tracks_with_featurings"))} titres avec au moins un featuring ·{" "}
          {fmt(v("artists_checked"))} artistes déjà cherchés.
        </p>
      </Card>

      <Card title="Activité par heure (48 h)">
        <div className="grid gap-6 md:grid-cols-2">
          <HourlyBars label="Pochettes trouvées" hours={h.hours} values={h.covers} />
          <HourlyBars label="Titres analysés (featurings)" hours={h.hours} values={h.featurings} />
          <HourlyBars label="Photos d'artistes trouvées" hours={h.hours} values={h.artistPhotos} />
          <HourlyBars label="Écoutes relevées (Spotify)" hours={h.hours} values={h.collected} />
          <HourlyBars
            label="Imports (écoutes, à leur dernière activité)"
            hours={h.hours}
            values={h.importedJobs}
          />
        </div>
      </Card>

      <Card title="Utilisateurs">
        <Table
          head={[
            "",
            "Nom",
            "Inscrit",
            "Importées",
            "Relevées",
            "Dernière écoute",
            "Dernier relevé",
            "Collecte",
            "Classement",
          ]}
          rows={stats.users.map((u) => [
            <Avatar
              key="a"
              name={u.displayName ?? "?"}
              url={u.avatarUrl}
              className="size-8 text-xs"
            />,
            u.displayName ?? "—",
            when(u.createdAt),
            fmt(u.imported),
            fmt(u.collected),
            when(u.lastPlay),
            u.lastCollectError ? (
              <span className="text-destructive">{u.lastCollectError}</span>
            ) : (
              when(u.lastCollectedAt)
            ),
            u.collecting ? "oui" : "non",
            u.publicProfile ? "oui" : "non",
          ])}
        />
      </Card>

      <Card title="Imports récents">
        {stats.jobs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aucun import en tâche de fond pour l&apos;instant.
          </p>
        ) : (
          <Table
            head={[
              "Utilisateur",
              "État",
              "Enregistrées",
              "Nouvelles",
              "Lancé",
              "Dernière activité",
            ]}
            rows={stats.jobs.map((j) => [
              j.displayName ?? "—",
              j.error ? (
                <span className="text-destructive">
                  {j.status} : {j.error}
                </span>
              ) : (
                j.status
              ),
              `${fmt(j.done)} / ${fmt(j.total)}`,
              fmt(j.inserted),
              when(j.createdAt),
              when(j.updatedAt),
            ])}
          />
        )}
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Tâches de fond">
          <ul className="flex flex-col gap-1 text-sm">
            <li>
              Analyses Deezer en cours :{" "}
              {stats.activeRuns.length === 0
                ? "aucune"
                : stats.activeRuns.map((r) => r.displayName ?? "?").join(", ")}
            </li>
            <li>Erreurs de collecte : {fmt(v("collect_errors"))}</li>
            <li>
              Blocages d&apos;API :{" "}
              {stats.blocks.length === 0
                ? "aucun"
                : stats.blocks.map((b) => `${b.name} jusqu'au ${when(b.until)}`).join(", ")}
            </li>
          </ul>
        </Card>
        <Card title="Base de données">
          <Coverage
            label={`Taille (plan gratuit Neon : ${bytes(NEON_FREE_BYTES)})`}
            done={stats.database.size}
            total={NEON_FREE_BYTES}
            format={bytes}
          />
          <Table
            head={["Table", "Lignes", "Taille"]}
            rows={stats.database.tables.map((t) => [t.name, fmt(t.rows), bytes(t.size)])}
          />
        </Card>
      </div>
    </div>
  );
}
