// POST /api/stats/metadata/run { userId } : passage suivant du remplissage des métadonnées,
// appelé par le passage précédent. Protégé par CRON_SECRET.
import { after } from "next/server";
import { z } from "zod";
import { rejectUnlessCron } from "@/lib/cron-auth";
import { continueMetadata } from "@/lib/metadata-scheduler";

export const maxDuration = 300;

export async function POST(request: Request): Promise<Response> {
  const rejected = rejectUnlessCron(request);
  if (rejected) return rejected;
  const parsed = z.object({ userId: z.uuid() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: "Corps attendu : { userId }" }, { status: 400 });
  after(() => continueMetadata(parsed.data.userId));
  return Response.json({ started: true }, { status: 202 });
}
