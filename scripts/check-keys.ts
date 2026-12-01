/**
 * npm run check-keys
 * Read-only check of every key in .env. Sends nothing and changes nothing.
 */
import { GoogleGenAI } from "@google/genai";

const line = (ok: boolean | null, name: string, detail: string) => console.log(`${ok === null ? "SKIP" : ok ? " OK " : "FAIL"}  ${name.padEnd(10)} ${detail}`);

async function main() {
  // Database
  if (process.env.DATABASE_URL) {
    try {
      const { default: postgres } = await import("postgres");
      const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1, connect_timeout: 10 });
      const [r] = await sql`select version()`;
      await sql.end();
      line(true, "Database", String(r.version).split(" ").slice(0, 2).join(" "));
    } catch (err) {
      line(false, "Database", (err as Error).message);
    }
  } else line(null, "Database", "DATABASE_URL empty: built-in PGlite will be used");

  // Gmail (logs in over SMTP and disconnects; sends nothing)
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    try {
      const { default: nodemailer } = await import("nodemailer");
      const t = nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        auth: { user: process.env.GMAIL_USER.trim(), pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, "") },
      });
      await t.verify();
      t.close();
      line(true, "Gmail", `logged in as ${process.env.GMAIL_USER.trim()}`);
    } catch (err) {
      line(false, "Gmail", (err as Error).message.split("\n")[0]);
    }
  } else line(null, "Gmail", "GMAIL_USER / GMAIL_APP_PASSWORD empty");

  // Resend
  if (process.env.RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` } });
    const body = (await res.json().catch(() => ({}))) as { data?: { name: string; status: string }[]; message?: string };
    if (res.ok) line(true, "Resend", `domains: ${(body.data ?? []).map((d) => `${d.name} (${d.status})`).join(", ") || "none yet"}`);
    else line(false, "Resend", body.message ?? `HTTP ${res.status} (a sending-only key can't list domains; that's fine)`);
  } else line(null, "Resend", "RESEND_API_KEY empty: emails will be simulated");
  line(!!process.env.EMAIL_FROM, "From", process.env.EMAIL_FROM || "EMAIL_FROM empty");
  line(!!process.env.INBOUND_DOMAIN, "Inbound", process.env.INBOUND_DOMAIN || "INBOUND_DOMAIN empty: replies matched by sender address only");
  line(!!process.env.RESEND_WEBHOOK_SECRET, "Webhook", process.env.RESEND_WEBHOOK_SECRET ? "secret set" : "RESEND_WEBHOOK_SECRET empty: webhook not verified");

  // Gemini
  if (process.env.GEMINI_API_KEY) {
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, apiVersion: "v1beta" });
      const model = process.env.GEMINI_MODEL || "gemini-flash-latest";
      const r = await ai.models.generateContent({ model, contents: "Reply with the word OK." });
      line(true, "Gemini", `${model}: ${(r.text ?? "").trim().slice(0, 20)}`);
    } catch (err) {
      line(false, "Gemini", (err as Error).message.slice(0, 200));
    }
  } else line(null, "Gemini", "GEMINI_API_KEY empty: keyword rules only");

  // QStash
  if (process.env.QSTASH_TOKEN) {
    const res = await fetch(`${process.env.QSTASH_URL || "https://qstash.upstash.io"}/v2/schedules`, { headers: { Authorization: `Bearer ${process.env.QSTASH_TOKEN}` } });
    line(res.ok, "QStash", res.ok ? `token works; ${((await res.json()) as unknown[]).length} schedule(s)` : `HTTP ${res.status}`);
  } else line(null, "QStash", "QSTASH_TOKEN empty: timers won't fire by themselves");
  line(!!(process.env.QSTASH_CURRENT_SIGNING_KEY && process.env.QSTASH_NEXT_SIGNING_KEY), "Signing", "QStash signing keys");
  line(!!process.env.CRON_SECRET, "Cron", process.env.CRON_SECRET ? "CRON_SECRET set" : "CRON_SECRET empty");
}

main();
