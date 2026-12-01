import { json } from "@/lib/http";
import { tick } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** The event page calls this every few seconds as a safety net if a timer is late. It only does work that is due. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    return json({ ok: true, ...(await tick({ runId: id })) });
  } catch (err) {
    return json({ ok: false, error: (err as Error).message }, 500);
  }
}
