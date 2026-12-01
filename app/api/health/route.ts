import { json } from "@/lib/http";
import { dbKind, getDb } from "@/lib/db";
import { deps } from "@/lib/deps";
import { appUrl } from "@/lib/scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Which services are connected (never shows the keys themselves). */
export async function GET() {
  let database = "ok";
  try {
    await getDb();
  } catch (err) {
    database = `error: ${(err as Error).message.slice(0, 120)}`;
  }
  const d = deps();
  return json({
    ok: database === "ok",
    database: { kind: dbKind(), status: database },
    email:
      d.mailer.kind === "gmail" ? "gmail (live)" : d.mailer.kind === "resend" ? "resend (live)" : "simulated (no GMAIL_USER/GMAIL_APP_PASSWORD or RESEND_API_KEY)",
    receivingKey: !!process.env.RESEND_API_KEY,
    inbound: process.env.INBOUND_DOMAIN ? `replies go to *@${process.env.INBOUND_DOMAIN}` : "not set (INBOUND_DOMAIN)",
    webhookSigned: !!process.env.RESEND_WEBHOOK_SECRET,
    ai: process.env.OPENROUTER_API_KEY
      ? `gemini via OpenRouter (${process.env.OPENROUTER_MODEL || "google/gemini-3.7-flash"})`
      : process.env.GEMINI_API_KEY ? `gemini (${process.env.GEMINI_MODEL || "gemini-flash-latest"})` : "keyword rules only (no GEMINI_API_KEY)",
    timers: d.scheduler.kind === "qstash" ? "qstash" : "none (QSTASH_TOKEN missing)",
    appUrl: appUrl(),
  });
}
