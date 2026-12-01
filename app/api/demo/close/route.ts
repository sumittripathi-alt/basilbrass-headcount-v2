import { json } from "@/lib/http";
import { closeRun, getRunView } from "@/lib/engine";
import { DEMO_FILE } from "@/lib/demo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Closes a guided-demo window early so the result can be shown at once. Real events can't be closed this way. */
export async function POST(req: Request) {
  const { runId } = (await req.json().catch(() => ({}))) as { runId?: string };
  const view = runId ? await getRunView(runId) : null;
  if (!view) return json({ ok: false, error: "Demo event not found." }, 404);
  if (view.run.fileName !== DEMO_FILE) return json({ ok: false, error: "Only guided-demo events can be closed early." }, 403);
  try {
    await closeRun(runId!, { force: true });
    const after = await getRunView(runId!);
    return json({ ok: true, status: after?.run.status, finalReport: after?.run.finalReport ?? null });
  } catch (err) {
    return json({ ok: false, error: (err as Error).message }, 500);
  }
}
