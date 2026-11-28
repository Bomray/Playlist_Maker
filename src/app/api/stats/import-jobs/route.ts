// POST /api/stats/import-jobs { total, chunks } : prépare l'import en tâche de fond d'un
// export (les morceaux suivent, puis /start). GET : dernier import, pour suivre sa progression.
import { z } from "zod";
import { getDb } from "@/lib/db";
import { createJob, currentJob } from "@/lib/db/import-jobs";
import { JOB_CHUNK } from "@/lib/stats-sync";
import { httpStatusFor, toUserError } from "@/lib/user-error";
import { requireUserId } from "@/providers/spotify/session";

const BodySchema = z.object({
  total: z.number().int().positive().max(5_000_000),
  chunks: z.number().int().positive().max(200),
});

function jsonError(e: unknown): Response {
  const error = toUserError(e);
  return Response.json({ error }, { status: httpStatusFor(error.kind) });
}

export async function POST(request: Request): Promise<Response> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Content-Type application/json attendu" }, { status: 415 });
  }
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.chunks < Math.ceil(parsed.data.total / JOB_CHUNK))
    return Response.json({ error: "Corps attendu : { total, chunks }" }, { status: 400 });
  try {
    const job = await createJob(getDb(), await requireUserId(), parsed.data);
    return Response.json({ id: job.id });
  } catch (e) {
    return jsonError(e);
  }
}

export async function GET(): Promise<Response> {
  try {
    return Response.json({ job: await currentJob(getDb(), await requireUserId()) });
  } catch (e) {
    return jsonError(e);
  }
}
