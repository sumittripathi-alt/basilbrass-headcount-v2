import { json } from "@/lib/http";
import { handleBounce, handleBounceNotice, handleReply } from "@/lib/engine";
import { bareAddress, fromAddress, tokenFromAddresses } from "@/lib/mail";
import { fetchReceivedEmail, htmlToText, isAutoReply, verifySvix } from "@/lib/mail/webhook";
import { getDb } from "@/lib/db";
import { activity } from "@/lib/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type ResendEvent = {
  type: string;
  data: {
    email_id?: string;
    id?: string;
    from?: string;
    to?: string[] | string;
    subject?: string;
    text?: string;
    html?: string;
    headers?: Record<string, string> | { name: string; value: string }[];
    bounce?: { message?: string; type?: string; subType?: string };
  };
};

const headerMap = (h: ResendEvent["data"]["headers"]): Record<string, string> =>
  Array.isArray(h) ? Object.fromEntries(h.map((x) => [x.name, x.value])) : (h ?? {});

/** Resend calls this for guest replies (email.received), bounces and spam complaints. */
export async function POST(req: Request) {
  const raw = await req.text();
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (secret && !verifySvix(raw, req.headers, secret)) return json({ ok: false, error: "bad signature" }, 401);

  let evt: ResendEvent;
  try {
    evt = JSON.parse(raw) as ResendEvent;
  } catch {
    return json({ ok: false, error: "not JSON" }, 400);
  }
  const d = evt.data ?? {};
  const emailId = d.email_id ?? d.id ?? "";

  try {
    if (evt.type === "email.received") {
      const asList = (v: unknown) => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []);
      // received_for = the address Resend actually received it on (our rsvp-<token>@ Reply-To).
      const to = [...asList(d.to), ...asList((d as Record<string, unknown>).received_for), ...asList((d as Record<string, unknown>).cc)];
      const from = bareAddress(d.from ?? "");
      let text = d.text;
      let headers = headerMap(d.headers);
      if (!text) {
        const full = await fetchReceivedEmail(emailId);
        text = full?.text || (full?.html ? htmlToText(full.html) : undefined);
        headers = { ...headers, ...(full?.headers ?? {}) };
      }
      if (!text && d.html) text = htmlToText(d.html);

      if (from && from === bareAddress(fromAddress())) return json({ ok: true, ignored: "our own email" });
      if (/^(mailer-daemon|postmaster)@/i.test(from) || /^(delivery status notification|undeliver|mail delivery (failed|subsystem)|returned mail)/i.test(d.subject ?? "")) {
        return json({ ok: true, bounceNotice: await handleBounceNotice(text ?? "") });
      }
      if (isAutoReply(d.subject, headers)) {
        const db = await getDb();
        await db.insert(activity).values({ runId: null, kind: "auto_reply", message: `Automatic reply from ${from} ignored (${d.subject ?? "no subject"}).` });
        return json({ ok: true, ignored: "automatic reply" });
      }
      const result = await handleReply({
        token: tokenFromAddresses(to),
        fromAddr: from,
        subject: d.subject ?? null,
        text: text ?? "",
        providerId: emailId || `in_${Date.now()}`,
      });
      return json({ ok: true, ...result, reading: undefined });
    }
    if (evt.type === "email.bounced" || evt.type === "email.failed") {
      const reason = d.bounce?.message || d.bounce?.type || evt.type.replace("email.", "");
      return json({ ok: true, result: await handleBounce(emailId, reason, "bounce") });
    }
    if (evt.type === "email.complained") {
      return json({ ok: true, result: await handleBounce(emailId, "marked as spam", "complaint") });
    }
    return json({ ok: true, ignored: evt.type });
  } catch (err) {
    console.error("webhook failed", err);
    // 500 makes Resend retry; replies are de-duplicated by email ID, so a retry is safe.
    return json({ ok: false, error: (err as Error).message }, 500);
  }
}
