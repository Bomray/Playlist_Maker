// GET /api/stats/metadata : avancement du remplissage (featurings, pochettes) des morceaux de
// l'utilisateur connecté. POST : le lance en tâche de fond s'il reste des morceaux à analyser.
import { after } from "next/server";
import { getDb } from "@/lib/db";
import { metadataProgress, metadataRunning } from "@/lib/db/metadata-progress";
import { continueMetadata } from "@/lib/metadata-scheduler";
import { httpStatusFor, toUserError } from "@/lib/user-error";
import { requireUserId } from "@/providers/spotify/session";

export const maxDuration = 300;

function jsonError(e: unknown): Response {
  const error = toUserError(e);
  return Response.json({ error }, { status: httpStatusFor(error.kind) });
}

export async function GET(): Promise<Response> {
  try {
    const userId = await requireUserId();
    const db = getDb();
    const [progress, running] = await Promise.all([
      metadataProgress(db, userId),
      metadataRunning(db, userId),
    ]);
    return Response.json({ ...progress, running });
  } catch (e) {
    return jsonError(e);
  }
}

export async function POST(): Promise<Response> {
  let userId: string;
  try {
    userId = await requireUserId();
    const progress = await metadataProgress(getDb(), userId);
    if (progress.done >= progress.total) return Response.json({ started: false });
  } catch (e) {
    return jsonError(e);
  }
  after(() => continueMetadata(userId));
  return Response.json({ started: true }, { status: 202 });
}
