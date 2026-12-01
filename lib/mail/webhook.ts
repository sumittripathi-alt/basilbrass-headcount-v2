import { createHmac, timingSafeEqual } from "node:crypto";

/** Resend signs webhooks with Svix: HMAC-SHA256 of "id.timestamp.body" using the whsec_ secret. */
export function verifySvix(body: string, headers: Headers, secret: string, nowMs = Date.now()): boolean {
  const id = headers.get("svix-id") ?? headers.get("webhook-id");
  const ts = headers.get("svix-timestamp") ?? headers.get("webhook-timestamp");
  const sigHeader = headers.get("svix-signature") ?? headers.get("webhook-signature");
  if (!id || !ts || !sigHeader) return false;
  if (Math.abs(nowMs / 1000 - Number(ts)) > 600) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest();
  return sigHeader.split(" ").some((part) => {
    const [, sig] = part.split(",");
    if (!sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(br|\/p|\/div|\/li|\/tr)\s*\/?>/gi, "\n")
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "")
    .replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Out-of-office and other machine replies must not count as an RSVP. */
export function isAutoReply(subject: string | null | undefined, headers: Record<string, string> = {}): boolean {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).toLowerCase()]));
  if (h["auto-submitted"] && h["auto-submitted"] !== "no") return true;
  if (h["x-autoreply"] || h["x-autorespond"] || h["x-auto-response-suppress"]?.includes("all")) return true;
  if (["auto_reply", "auto-reply", "bulk", "junk"].includes(h["precedence"] ?? "")) return true;
  return /^(auto(matic)?[ -]?reply|out of (the )?office|ooo\b|autoreply|away from (the )?office|undeliverable|delivery status notification|mail delivery failed)/i.test(
    (subject ?? "").replace(/^(re|fw|fwd):\s*/i, "").trim(),
  );
}

/** Body of a received email. Resend's webhook carries the metadata; the text is fetched from its API. */
export async function fetchReceivedEmail(emailId: string): Promise<{ text?: string; html?: string; headers?: Record<string, string> } | null> {
  const key = process.env.RESEND_API_KEY;
  if (!key || !emailId) return null;
  for (const path of [`emails/receiving/${emailId}`, `emails/${emailId}/receiving`]) {
    try {
      const res = await fetch(`https://api.resend.com/${path}`, { headers: { Authorization: `Bearer ${key}` } });
      if (res.ok) return (await res.json()) as { text?: string; html?: string; headers?: Record<string, string> };
    } catch {
      /* try next */
    }
  }
  return null;
}
