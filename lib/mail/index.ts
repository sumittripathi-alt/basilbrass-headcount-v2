import { Resend } from "resend";

export type OutMail = {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
  attachments?: { filename: string; content: Buffer }[];
};

export type SendResult = { status: "sent" | "simulated" | "skipped" | "failed"; providerId?: string; error?: string };

export interface Mailer {
  readonly kind: "resend" | "gmail" | "simulated" | "test";
  send(mail: OutMail): Promise<SendResult>;
  /** Sends many plain emails (no attachments) using as few API calls as possible. */
  sendMany(mails: OutMail[]): Promise<SendResult[]>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const gmailUser = () => process.env.GMAIL_USER?.trim();
const gmailPass = () => process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");

/** The From header. With Gmail it must be the Gmail address itself (Gmail rewrites anything else). */
export function fromAddress(): string {
  const configured = process.env.EMAIL_FROM || "Basil & Brass RSVPs <rsvp@example.com>";
  const user = gmailUser();
  if (user && gmailPass()) {
    const name = configured.match(/^\s*"?([^"<]+?)"?\s*</)?.[1] ?? "Basil & Brass RSVPs";
    return `${name} <${user}>`;
  }
  return configured;
}

/**
 * Sending through a Gmail account (SMTP + App Password). No domain needed.
 * Replies still come back through Resend Inbound, because every email's Reply-To is our receiving address.
 */
const GMAIL_PARALLEL = 4;

export class GmailMailer implements Mailer {
  readonly kind = "gmail" as const;
  private transport: Promise<import("nodemailer").Transporter>;
  constructor(user: string, pass: string) {
    this.transport = import("nodemailer").then((nm) =>
      nm.createTransport({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        auth: { user, pass },
        pool: true,
        maxConnections: GMAIL_PARALLEL,
        maxMessages: 100,
        connectionTimeout: 15_000,
        socketTimeout: 30_000,
      }),
    );
  }

  async send(m: OutMail): Promise<SendResult> {
    let lastError = "unknown error";
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const t = await this.transport;
        const info = await t.sendMail({
          from: fromAddress(),
          to: m.to,
          subject: m.subject,
          text: m.text,
          ...(m.replyTo ? { replyTo: m.replyTo } : {}),
          ...(m.attachments?.length ? { attachments: m.attachments.map((a) => ({ filename: a.filename, content: a.content })) } : {}),
        });
        if (info.rejected?.length) return { status: "failed", error: `rejected: ${info.rejected.join(", ")}` };
        return { status: "sent", providerId: info.messageId };
      } catch (err) {
        lastError = (err as Error).message;
        // Wrong password / account problem: retrying won't help.
        if (/Invalid login|Username and Password not accepted|EAUTH|535/i.test(lastError)) break;
      }
      await sleep(1000 * (attempt + 1));
    }
    return { status: "failed", error: lastError.slice(0, 300) };
  }

  /** A few at a time over pooled connections, so 120 invites finish well inside one request. */
  async sendMany(mails: OutMail[]): Promise<SendResult[]> {
    const out: SendResult[] = new Array(mails.length);
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(GMAIL_PARALLEL, mails.length) }, async () => {
        for (let i = next++; i < mails.length; i = next++) {
          out[i] = await this.send(mails[i]);
          await sleep(100); // stay well under Gmail's rate limits
        }
      }),
    );
    return out;
  }
}

/** Real sending through Resend, with retries on rate limits and short outages. */
export class ResendMailer implements Mailer {
  readonly kind = "resend" as const;
  private client: Resend;
  constructor(apiKey: string) {
    this.client = new Resend(apiKey);
  }

  private payload(m: OutMail) {
    return {
      from: fromAddress(),
      to: [m.to],
      subject: m.subject,
      text: m.text,
      ...(m.replyTo ? { replyTo: m.replyTo } : {}),
      ...(m.attachments?.length ? { attachments: m.attachments.map((a) => ({ filename: a.filename, content: a.content })) } : {}),
    };
  }

  async send(m: OutMail): Promise<SendResult> {
    let lastError = "unknown error";
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const { data, error } = await this.client.emails.send(this.payload(m));
        if (!error && data?.id) return { status: "sent", providerId: data.id };
        lastError = error ? `${error.name}: ${error.message}` : "no id returned";
        const retryable = !error || /rate|limit|429|5\d\d|internal|timeout|unavailable/i.test(lastError);
        if (!retryable) break;
      } catch (err) {
        lastError = (err as Error).message;
      }
      await sleep(800 * (attempt + 1));
    }
    return { status: "failed", error: lastError };
  }

  async sendMany(mails: OutMail[]): Promise<SendResult[]> {
    const results: SendResult[] = [];
    for (let i = 0; i < mails.length; i += 100) {
      const chunk = mails.slice(i, i + 100);
      let done = false;
      for (let attempt = 0; attempt < 3 && !done; attempt++) {
        try {
          const { data, error } = await this.client.batch.send(chunk.map((m) => this.payload(m)));
          const ids = (data as unknown as { data?: { id: string }[] } | null)?.data;
          if (!error && ids && ids.length === chunk.length) {
            ids.forEach((d) => results.push({ status: "sent", providerId: d.id }));
            done = true;
          } else if (error && !/rate|limit|429|5\d\d|internal/i.test(`${error.name} ${error.message}`)) {
            break; // e.g. one bad address rejects the whole batch: fall back to one-by-one
          }
        } catch {
          /* retry */
        }
        if (!done) await sleep(1000 * (attempt + 1));
      }
      if (!done) {
        for (const m of chunk) {
          results.push(await this.send(m));
          await sleep(250);
        }
      }
      if (i + 100 < mails.length) await sleep(600);
    }
    return results;
  }
}

/** No Resend key: nothing leaves the app, but every email is still recorded and shown on the event page. */
export class SimulatedMailer implements Mailer {
  readonly kind = "simulated" as const;
  async send(): Promise<SendResult> {
    return { status: "simulated" };
  }
  async sendMany(mails: OutMail[]): Promise<SendResult[]> {
    return mails.map(() => ({ status: "simulated" }));
  }
}

/** Tests: keeps every email in memory. */
export class TestMailer implements Mailer {
  readonly kind = "test" as const;
  sent: OutMail[] = [];
  failNext = 0;
  async send(m: OutMail): Promise<SendResult> {
    if (this.failNext > 0) {
      this.failNext--;
      return { status: "failed", error: "test failure" };
    }
    this.sent.push(m);
    return { status: "sent", providerId: `test_${this.sent.length}_${Math.random().toString(36).slice(2, 8)}` };
  }
  async sendMany(mails: OutMail[]): Promise<SendResult[]> {
    const out: SendResult[] = [];
    for (const m of mails) out.push(await this.send(m));
    return out;
  }
  to(addr: string) {
    return this.sent.filter((m) => m.to === addr);
  }
  bySubject(re: RegExp) {
    return this.sent.filter((m) => re.test(m.subject));
  }
}

/**
 * Which sender to use:
 * - EMAIL_PROVIDER=gmail / resend / simulated forces one.
 * - Otherwise: Gmail if GMAIL_USER + GMAIL_APP_PASSWORD are set, then Resend if RESEND_API_KEY is set, else simulated.
 * (Resend's key is still used for receiving replies either way.)
 */
export function defaultMailer(): Mailer {
  const forced = process.env.EMAIL_PROVIDER?.trim().toLowerCase();
  const user = gmailUser();
  const pass = gmailPass();
  const key = process.env.RESEND_API_KEY;
  if (forced === "simulated") return new SimulatedMailer();
  if (forced === "resend" && key) return new ResendMailer(key);
  if ((forced === "gmail" || !forced) && user && pass) return new GmailMailer(user, pass);
  if (key && forced !== "gmail") return new ResendMailer(key);
  return new SimulatedMailer();
}

/** Reply-To address that tells us exactly which guest replied. */
export function replyToFor(token: string): string | undefined {
  const domain = process.env.INBOUND_DOMAIN?.trim();
  return domain ? `rsvp-${token}@${domain}` : undefined;
}

export function tokenFromAddresses(addrs: string[]): string | null {
  for (const a of addrs) {
    const m = a.toLowerCase().match(/rsvp[-+]([a-z0-9]{6,32})@/);
    if (m) return m[1];
  }
  return null;
}

/** "Neha Joshi <neha@x.com>" -> "neha@x.com" */
export function bareAddress(s: string): string {
  const m = s.match(/<([^>]+)>/);
  return (m ? m[1] : s).trim().toLowerCase();
}
