import { json } from "@/lib/http";
import { startRun } from "@/lib/engine";
import { isEmail } from "@/lib/roster";
import { DEMO_FILE, demoWorkbook } from "@/lib/demo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Starts the guided demo event. Body (optional): {"hostEmail": "you@x.com"} to receive the real final headcount. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { hostEmail?: unknown };
  const raw = typeof body.hostEmail === "string" ? body.hostEmail.trim().toLowerCase() : "";
  if (raw && !isEmail(raw)) return json({ ok: false, error: `"${raw}" isn't a valid email address.` }, 400);
  try {
    const result = await startRun({ bytes: await demoWorkbook(raw || "host@example.com"), fileName: DEMO_FILE, demo: true });
    return json(result, result.ok ? 200 : result.status === "RATE_LIMITED" ? 429 : 422);
  } catch (err) {
    return json({ ok: false, error: (err as Error).message }, 500);
  }
}
