import { Client, Receiver } from "@upstash/qstash";

/**
 * Timers. QStash calls /api/tick at the exact moment each reminder and the window close are due.
 * The tick works out what is due from the database, so a late, early, or repeated call is harmless.
 */
export interface Scheduler {
  readonly kind: "qstash" | "none";
  schedule(runId: string, times: Date[]): Promise<{ scheduled: number; note?: string }>;
}

export function appUrl(): string | null {
  const explicit = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (explicit && !/localhost|127\.0\.0\.1/.test(explicit)) return explicit;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return explicit || null;
}

export class QStashScheduler implements Scheduler {
  readonly kind = "qstash" as const;
  private client: Client;
  constructor(token: string) {
    this.client = new Client({ token, ...(process.env.QSTASH_URL ? { baseUrl: process.env.QSTASH_URL } : {}) });
  }
  async schedule(runId: string, times: Date[]) {
    const base = appUrl();
    if (!base || /localhost|127\.0\.0\.1/.test(base)) return { scheduled: 0, note: "no public URL for QStash to call" };
    let scheduled = 0;
    const errors: string[] = [];
    for (const t of times) {
      try {
        await this.client.publishJSON({
          url: `${base}/api/tick`,
          body: { runId },
          // A few seconds after the due time, so the work is definitely due when it arrives.
          notBefore: Math.ceil(t.getTime() / 1000) + 3,
          retries: 3,
          deduplicationId: `${runId}-${t.getTime()}`,
        });
        scheduled++;
      } catch (err) {
        errors.push((err as Error).message);
      }
    }
    return { scheduled, note: errors.length ? `QStash errors: ${errors[0]}` : undefined };
  }
}

export class NoScheduler implements Scheduler {
  readonly kind = "none" as const;
  async schedule() {
    return { scheduled: 0, note: "QStash not set up; timers run when /api/tick is called" };
  }
}

export function defaultScheduler(): Scheduler {
  return process.env.QSTASH_TOKEN ? new QStashScheduler(process.env.QSTASH_TOKEN) : new NoScheduler();
}

export async function verifyQStash(signature: string | null, body: string): Promise<boolean> {
  const current = process.env.QSTASH_CURRENT_SIGNING_KEY;
  const next = process.env.QSTASH_NEXT_SIGNING_KEY;
  if (!signature || !current || !next) return false;
  try {
    return await new Receiver({ currentSigningKey: current, nextSigningKey: next }).verify({ signature, body });
  } catch {
    return false;
  }
}
