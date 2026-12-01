import { json } from "@/lib/http";
import { tick } from "@/lib/engine";
import { verifyQStash } from "@/lib/scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Runs everything that is due: reminders, window closes, final-email retries.
 * Called by QStash at each due time (signed), Vercel's daily cron (CRON_SECRET), or by hand with the secret.
 * Safe to call any number of times.
 */
async function authorised(req: Request, body: string): Promise<boolean> {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") === `Bearer ${secret}`) return true;
  if (secret && new URL(req.url).searchParams.get("key") === secret) return true;
  if (await verifyQStash(req.headers.get("upstash-signature"), body)) return true;
  // Nothing configured yet (local development): allow.
  return !secret && !process.env.QSTASH_CURRENT_SIGNING_KEY;
}

async function run(req: Request) {
  const body = req.method === "POST" ? await req.text() : "";
  if (!(await authorised(req, body))) return json({ ok: false, error: "unauthorised" }, 401);
  let runId: string | null = null;
  try {
    runId = body ? ((JSON.parse(body) as { runId?: string }).runId ?? null) : null;
  } catch {
    /* plain tick */
  }
  try {
    // Always checks every open event, so a missed timer anywhere gets caught too.
    const result = await tick();
    return json({ ok: true, requestedRun: runId, ...result });
  } catch (err) {
    console.error("tick failed", err);
    return json({ ok: false, error: (err as Error).message }, 500);
  }
}

export const GET = run;
export const POST = run;
