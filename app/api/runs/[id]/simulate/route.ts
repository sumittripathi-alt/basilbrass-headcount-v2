import { json } from "@/lib/http";
import { simulateReply } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Demo tool: pretend a guest replied, through exactly the same path as a real email. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (process.env.DEMO_TOOLS === "false") return json({ ok: false, error: "Demo tools are turned off." }, 403);
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { guestId?: string; text?: string };
  if (!body.guestId || !body.text?.trim()) return json({ ok: false, error: "Send { guestId, text }." }, 400);
  try {
    return json({ ok: true, ...(await simulateReply(id, body.guestId.trim(), body.text.slice(0, 4000))) });
  } catch (err) {
    return json({ ok: false, error: (err as Error).message }, 500);
  }
}
