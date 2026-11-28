// Blocages d'API en base (partagés par toutes les instances du serveur et la tâche horaire).
import { z } from "zod";
import type { Db } from "./types";

/** Fin du blocage en ms, ou `null` si l'API est utilisable. */
export async function blockedUntil(db: Db, name: string, now = Date.now()): Promise<number | null> {
  const rows = await db.query("SELECT until FROM api_blocks WHERE name = $1", [name]);
  const until = z
    .array(z.object({ until: z.coerce.date() }))
    .parse(rows)[0]
    ?.until.getTime();
  return until !== undefined && until > now ? until : null;
}

export async function blockApi(db: Db, name: string, until: number): Promise<void> {
  await db.query(
    `INSERT INTO api_blocks (name, until) VALUES ($1, $2)
     ON CONFLICT (name) DO UPDATE SET until = GREATEST(api_blocks.until, EXCLUDED.until)`,
    [name, new Date(until).toISOString()],
  );
}
