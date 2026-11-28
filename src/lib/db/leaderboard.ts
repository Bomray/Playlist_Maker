// Classement entre utilisateurs (ceux qui ont choisi d'y apparaître), calculé en SQL : le
// temps d'écoute de musique et les écoutes (≥ 30 s) sur une période.
import { z } from "zod";
import type { Db } from "./types";

export async function setPublicProfile(db: Db, userId: string, visible: boolean): Promise<void> {
  await db.query("UPDATE users SET public_profile = $2, updated_at = now() WHERE id = $1", [
    userId,
    visible,
  ]);
}

export async function isPublicProfile(db: Db, userId: string): Promise<boolean> {
  const rows = await db.query("SELECT public_profile FROM users WHERE id = $1", [userId]);
  return z.array(z.object({ public_profile: z.boolean() })).parse(rows)[0]?.public_profile ?? false;
}

export interface LeaderboardEntry {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
  msPlayed: number;
  plays: number;
  /** Aucun export importé : seules les écoutes relevées depuis l'inscription comptent. */
  partial: boolean;
  /** Part du temps venant des relevés automatiques (durée du morceau, pas le temps écouté). */
  estimatedShare: number;
}

const Row = z.object({
  id: z.string(),
  display_name: z.string().nullable(),
  avatar_url: z.string().nullable(),
  ms: z.coerce.number(),
  api_ms: z.coerce.number(),
  plays: z.coerce.number(),
  has_import: z.boolean(),
});

/**
 * Bornes incluses en ms (absentes = depuis le début / jusqu'à maintenant). Même règle que la
 * page Stats, « l'export fait foi » : sur la période couverte par l'export d'un utilisateur,
 * ses écoutes relevées automatiquement sont ignorées.
 */
export async function leaderboard(
  db: Db,
  { from, to }: { from?: number; to?: number },
): Promise<LeaderboardEntry[]> {
  const rows = await db.query(
    `WITH coverage AS (
       SELECT user_id, min(ended_at) AS from_ts, max(ended_at) AS to_ts
       FROM plays WHERE source = 'import' GROUP BY user_id
     )
     SELECT u.id, u.display_name, u.avatar_url,
       coalesce(sum(p.ms_played), 0)::bigint AS ms,
       coalesce(sum(p.ms_played) FILTER (WHERE p.source = 'api'), 0)::bigint AS api_ms,
       count(p.ended_at) FILTER (WHERE p.ms_played >= 30000)::int AS plays,
       (c.user_id IS NOT NULL) AS has_import
     FROM users u
     LEFT JOIN coverage c ON c.user_id = u.id
     LEFT JOIN (plays p JOIN tracks t ON t.id = p.track_id AND t.kind = 'music')
       ON p.user_id = u.id
       AND ($1::timestamptz IS NULL OR p.ended_at >= $1)
       AND ($2::timestamptz IS NULL OR p.ended_at <= $2)
       AND NOT (p.source = 'api' AND c.from_ts IS NOT NULL
                AND p.ended_at BETWEEN c.from_ts AND c.to_ts)
     WHERE u.public_profile
     GROUP BY u.id, c.user_id
     ORDER BY ms DESC, u.display_name`,
    [
      from === undefined ? null : new Date(from).toISOString(),
      to === undefined ? null : new Date(to).toISOString(),
    ],
  );
  return z
    .array(Row)
    .parse(rows)
    .map((r) => ({
      userId: r.id,
      displayName: r.display_name,
      avatarUrl: r.avatar_url,
      msPlayed: r.ms,
      plays: r.plays,
      partial: !r.has_import,
      estimatedShare: r.ms > 0 ? r.api_ms / r.ms : 0,
    }));
}

/** Années couvertes par les écoutes des utilisateurs du classement (sélecteur de période). */
export async function leaderboardYears(db: Db): Promise<number[]> {
  const rows = await db.query(
    `SELECT DISTINCT extract(year FROM p.ended_at)::int AS year
     FROM plays p JOIN users u ON u.id = p.user_id
     WHERE u.public_profile ORDER BY year`,
  );
  return z
    .array(z.object({ year: z.coerce.number() }))
    .parse(rows)
    .map((r) => r.year);
}
