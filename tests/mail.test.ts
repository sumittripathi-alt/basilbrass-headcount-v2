import { afterEach, describe, expect, it } from "vitest";
import { bareAddress, defaultMailer, fromAddress, replyToFor, tokenFromAddresses } from "@/lib/mail";
import { isAutoReply, verifySvix } from "@/lib/mail/webhook";
import { createHmac } from "node:crypto";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("choosing the sender", () => {
  it("uses Gmail when the Gmail account is set, even with a Resend key", () => {
    Object.assign(process.env, { GMAIL_USER: "bb.rsvp@gmail.com", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop", RESEND_API_KEY: "re_x", EMAIL_PROVIDER: "" });
    expect(defaultMailer().kind).toBe("gmail");
  });
  it("falls back to Resend, then to simulated", () => {
    Object.assign(process.env, { GMAIL_USER: "", GMAIL_APP_PASSWORD: "", RESEND_API_KEY: "re_x", EMAIL_PROVIDER: "" });
    expect(defaultMailer().kind).toBe("resend");
    process.env.RESEND_API_KEY = "";
    expect(defaultMailer().kind).toBe("simulated");
  });
  it("From is the Gmail address with the configured display name", () => {
    Object.assign(process.env, { GMAIL_USER: "bb.rsvp@gmail.com", GMAIL_APP_PASSWORD: "x", EMAIL_FROM: '"Basil & Brass RSVPs" <onboarding@resend.dev>' });
    expect(fromAddress()).toBe("Basil & Brass RSVPs <bb.rsvp@gmail.com>");
  });
});

describe("routing replies", () => {
  it("builds and reads the per-guest Reply-To token on a resend.app address", () => {
    process.env.INBOUND_DOMAIN = "abc123.resend.app";
    const addr = replyToFor("0a1b2c3d4e5f6a7b")!;
    expect(addr).toBe("rsvp-0a1b2c3d4e5f6a7b@abc123.resend.app");
    expect(tokenFromAddresses(["Someone <x@y.com>", addr.toUpperCase()])).toBe("0a1b2c3d4e5f6a7b");
    expect(bareAddress('"Neha Joshi" <Neha@X.com>')).toBe("neha@x.com");
  });
  it("spots automatic replies", () => {
    expect(isAutoReply("Automatic reply: You're invited")).toBe(true);
    expect(isAutoReply("Out of Office")).toBe(true);
    expect(isAutoReply("Re: [EV-01] You're invited", { "Auto-Submitted": "auto-replied" })).toBe(true);
    expect(isAutoReply("Re: [EV-01] You're invited")).toBe(false);
  });
  it("verifies Resend (Svix) webhook signatures", () => {
    const secret = "whsec_" + Buffer.from("supersecretkey123").toString("base64");
    const body = '{"type":"email.received"}';
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", Buffer.from("supersecretkey123")).update(`msg_1.${ts}.${body}`).digest("base64");
    const h = new Headers({ "svix-id": "msg_1", "svix-timestamp": ts, "svix-signature": `v1,${sig}` });
    expect(verifySvix(body, h, secret)).toBe(true);
    expect(verifySvix(body + " ", h, secret)).toBe(false);
  });
});

describe("Gmail batch sending", () => {
  it("sends in parallel but returns results in the original order", async () => {
    const { GmailMailer } = await import("@/lib/mail");
    class FakeGmail extends GmailMailer {
      async send(m: { to: string }) {
        await new Promise((r) => setTimeout(r, m.to.startsWith("slow") ? 30 : 1));
        return { status: "sent" as const, providerId: m.to };
      }
    }
    const g = new FakeGmail("a@b.co", "x");
    const mails = ["slow1@x.in", "a@x.in", "slow2@x.in", "b@x.in", "c@x.in", "d@x.in"].map((to) => ({ to, subject: "s", text: "t" }));
    const t0 = Date.now();
    const res = await g.sendMany(mails);
    expect(res.map((r) => r.providerId)).toEqual(mails.map((m) => m.to));
    expect(Date.now() - t0).toBeLessThan(6 * 130); // faster than one-by-one with the old 250 ms gap
  });
});
