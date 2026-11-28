// D'où vient l'historique enregistré : export importé, relevés automatiques, et relevés
// ignorés parce que l'export couvre déjà leur période (règle « l'export fait foi »).
import { z } from "zod";
import type { Db } from "./types";

export interface HistorySources {
  imported: number;
  collected: number;
  /** Relevés automatiques non comptés : leur date est dans la période de l'export. */
  collectedHidden: number;
  /** Première et dernière écoute importée (ms), `null` sans export. */
  importFrom: number | null;
  importTo: number | null;
}

const toMs = (v: unknown) => (v === null ? null : new Date(v as string | Date).getTime());

export async function historySources(db: Db, userId: string): Promise<HistorySources> {
  const rows = await db.query(
    `WITH coverage AS (
       SELECT min(ended_at) AS from_ts, max(ended_at) AS to_ts
       FROM plays WHERE user_id = $1 AND source = 'import'
     )
     SELECT
       count(*) FILTER (WHERE p.source = 'import')::int AS imported,
       count(*) FILTER (WHERE p.source = 'api')::int AS collected,
       count(*) FILTER (WHERE p.source = 'api' AND c.from_ts IS NOT NULL
                        AND p.ended_at BETWEEN c.from_ts AND c.to_ts)::int AS hidden,
       min(c.from_ts) AS import_from, min(c.to_ts) AS import_to
     FROM coverage c LEFT JOIN plays p ON p.user_id = $1`,
    [userId],
  );
  const r = z
    .object({
      imported: z.number(),
      collected: z.number(),
      hidden: z.number(),
      import_from: z.unknown(),
      import_to: z.unknown(),
    })
    .parse(rows[0]);
  return {
    imported: r.imported,
    collected: r.collected,
    collectedHidden: r.hidden,
    importFrom: toMs(r.import_from),
    importTo: toMs(r.import_to),
  };
}
