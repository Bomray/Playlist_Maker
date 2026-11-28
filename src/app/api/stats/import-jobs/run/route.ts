// POST /api/stats/import-jobs/run { id } : passage suivant d'un import en tâche de fond,
// appelé par le passage précédent. Protégé par CRON_SECRET.
import { after } from "next/server";
import { z } from "zod";
import { rejectUnlessCron } from "@/lib/cron-auth";
import { continueImport } from "@/lib/import-scheduler";

export const maxDuration = 300;

export async function POST(request: Request): Promise<Response> {
  const rejected = rejectUnlessCron(request);
  if (rejected) return rejected;
  const parsed = z.object({ id: z.uuid() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Corps attendu : { id }" }, { status: 400 });
  after(() => continueImport(parsed.data.id));
  return Response.json({ started: true }, { status: 202 });
}
