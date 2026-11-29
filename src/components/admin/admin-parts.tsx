// Briques du back-office : chiffre clé, barre de couverture, barres par heure, tableau.
import type { ReactNode } from "react";
import { ProgressBar } from "@/components/layout/progress-bar";

const int = new Intl.NumberFormat("fr-FR");
export const fmt = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : int.format(v);
const timeFmt = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" });
export const when = (t: number | null) => (t === null ? "—" : timeFmt.format(t));

/** « 512 Mo », « 1,2 Go ». */
export function bytes(n: number): string {
  if (n < 1024 ** 2) return `${int.format(Math.round(n / 1024))} Ko`;
  if (n < 1024 ** 3) return `${int.format(Math.round(n / 1024 ** 2))} Mo`;
  return `${(n / 1024 ** 3).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Go`;
}

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="glass flex flex-col gap-4 rounded-3xl p-4 sm:p-6">
      <h2 className="font-heading text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col rounded-2xl bg-background/50 px-4 py-3">
      <span className="font-heading text-2xl font-bold tabular-nums">{value}</span>
      <span className="text-sm text-muted-foreground">{label}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

export function Coverage({
  label,
  done,
  total,
  format = fmt,
}: {
  label: string;
  done: number;
  total: number;
  format?: (n: number) => string;
}) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 100;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className="text-muted-foreground tabular-nums">
          {format(done)} / {format(total)} · {pct} %
        </span>
      </div>
      <ProgressBar value={done} max={Math.max(1, total)} label={label} />
    </div>
  );
}

const hourFmt = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const dayHourFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "short", hour: "2-digit" });

/** Barres par heure sur 48 h ; valeur au survol (title) et total écrit. */
export function HourlyBars({
  label,
  hours,
  values,
}: {
  label: string;
  hours: number[];
  values: number[];
}) {
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const last = values.at(-1) ?? 0;
  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="flex justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground tabular-nums">
          {fmt(total)} en 48 h · {fmt(last)} cette heure
        </span>
      </figcaption>
      <div aria-hidden className="flex h-20 items-end gap-px border-b border-border">
        {values.map((v, i) => (
          <div
            key={hours[i]}
            title={`${dayHourFmt.format(hours[i]!)} h : ${fmt(v)}`}
            className="flex-1 rounded-t-sm bg-viz-series/80 hover:bg-viz-series"
            style={{ height: `${(v / max) * 100}%`, minHeight: v > 0 ? 2 : 0 }}
          />
        ))}
      </div>
      <div aria-hidden className="flex justify-between text-xs text-muted-foreground">
        <span>{hourFmt.format(hours[0]!)}</span>
        <span>il y a 24 h</span>
        <span>maintenant</span>
      </div>
      <span className="sr-only">
        {label} : {total} sur 48 heures, {last} sur l&apos;heure en cours.
      </span>
    </figure>
  );
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="thin-scrollbar overflow-x-auto">
      <table className="w-full min-w-max text-left text-sm">
        <thead className="text-muted-foreground">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-2 py-1.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border">
              {r.map((c, j) => (
                <td key={j} className="px-2 py-1.5 align-top tabular-nums">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
