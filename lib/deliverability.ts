import { resolveMx, resolve4 } from "node:dns/promises";
import { isReservedDomain } from "./roster";

/**
 * Free check, no API: can this email's domain receive mail at all?
 * Reserved test domains (example.com, .test, ...) never can.
 * A DNS failure counts as "maybe", so a flaky lookup never blocks a real guest.
 */
export type Deliverability = { ok: true } | { ok: false; reason: string };

const cache = new Map<string, Promise<Deliverability>>();

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | "timeout"> {
  return Promise.race([p, new Promise<"timeout">((r) => setTimeout(() => r("timeout"), ms))]);
}

async function checkDomain(domain: string): Promise<Deliverability> {
  try {
    const mx = await withTimeout(resolveMx(domain), 3000);
    if (mx === "timeout") return { ok: true };
    if (mx.length > 0 && !(mx.length === 1 && mx[0].exchange === "")) return { ok: true };
    return { ok: false, reason: `${domain} does not accept email (null MX record)` };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOTFOUND" || code === "ENODATA") {
      // No MX: mail falls back to the A record, if the domain exists at all.
      try {
        const a = await withTimeout(resolve4(domain), 3000);
        if (a === "timeout" || a.length) return { ok: true };
      } catch {
        /* fall through */
      }
      return { ok: false, reason: `the domain ${domain} doesn't exist or can't receive email` };
    }
    return { ok: true };
  }
}

export async function checkDeliverable(email: string): Promise<Deliverability> {
  if (process.env.SKIP_RESERVED_DOMAINS !== "false" && isReservedDomain(email))
    return { ok: false, reason: `${email.split("@")[1]} is a reserved test domain that can't receive email` };
  if (process.env.SKIP_MX_CHECK === "1") return { ok: true };
  const domain = email.split("@")[1]?.toLowerCase();
  if (!domain) return { ok: false, reason: "no domain" };
  let p = cache.get(domain);
  if (!p) {
    p = checkDomain(domain);
    cache.set(domain, p);
  }
  return p;
}
