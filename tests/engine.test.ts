import { beforeEach, describe, expect, it } from "vitest";
import { resetDbForTests } from "@/lib/db";
import { resetDeps, setDeps } from "@/lib/deps";
import { TestMailer } from "@/lib/mail";
import { NoScheduler } from "@/lib/scheduler";
import { readWithRules } from "@/lib/ai/rules";
import { getRunView, handleBounce, handleBounceNotice, handleReply, simulateReply, startRun, tick } from "@/lib/engine";
import { buildWorkbook, sampleEvent, type WbGuest } from "@/lib/workbook";

let clock: Date;
let mailer: TestMailer;
const advance = (min: number) => (clock = new Date(clock.getTime() + min * 60_000));

beforeEach(() => {
  process.env.DB_MEMORY = "1";
  process.env.SKIP_RESERVED_DOMAINS = "false"; // the tests use host@example.com and check it receives mail
  resetDbForTests();
  resetDeps();
  clock = new Date("2026-12-01T10:00:00Z");
  mailer = new TestMailer();
  setDeps({
    now: () => clock,
    mailer,
    scheduler: new NoScheduler(),
    readReply: async (text, ctx) => readWithRules(text, ctx),
    checkDeliverable: async (email) => (email.endsWith("@bounce.test") ? { ok: false, reason: "reserved test domain" } : { ok: true }),
  });
});

const G = (id: string, vip = "No"): WbGuest => ({ guest_id: id, name: `Guest ${id}`, email: `${id.toLowerCase()}@guests.in`, vip });

async function start(guests: WbGuest[], ev = {}) {
  const res = await startRun({ bytes: await buildWorkbook({ guests, event: sampleEvent(ev) }), fileName: "t.xlsx" });
  expect(res.status, JSON.stringify(res.errors)).toBe("STARTED");
  return res.runId!;
}

describe("full RSVP run", () => {
  it("runs the brief's example end to end", async () => {
    const runId = await start([G("G001", "Yes"), G("G002"), G("G003"), G("G004", "Yes"), G("G005"), G("G006")], { venue_capacity: 4 });

    // Everyone gets exactly one invitation, subject tagged with the event ID.
    expect(mailer.bySubject(/invited/).length).toBe(6);
    expect(mailer.sent.every((m) => m.subject.startsWith("[EV-01] "))).toBe(true);

    advance(2);
    await simulateReply(runId, "G002", "Sorry, can't make it");
    advance(1);
    await simulateReply(runId, "G003", "Yes, will bring my wife. She's vegetarian.");
    advance(1);
    await simulateReply(runId, "G005", "Count me in, +1, both of us are Jain");
    advance(1);
    await simulateReply(runId, "G001", "Yes, coming alone.");
    advance(1);
    await simulateReply(runId, "G006", "maybe, let me check");
    expect(mailer.bySubject(/Quick check/).map((m) => m.to)).toEqual(["g006@guests.in"]);

    // Reminder 1 at +15 min goes only to people who haven't replied (G004).
    advance(10); // t = 16
    await tick();
    expect(mailer.bySubject(/Reminder/).map((m) => m.to)).toEqual(["g004@guests.in"]);
    await simulateReply(runId, "G006", "still not sure honestly");
    advance(15); // t = 31
    await tick();
    expect(mailer.bySubject(/Last reminder/).map((m) => m.to)).toEqual(["g004@guests.in"]);
    advance(10); // t = 41
    await tick();
    expect(mailer.bySubject(/[Rr]eminder/).length).toBe(2); // never more than two

    // Declined guest is never emailed again.
    advance(5); // t = 46 -> window closed
    const r = await tick();
    expect(r.closed).toEqual([runId]);

    const esc = mailer.bySubject(/ESCALATION/);
    expect(esc.map((m) => [m.to, m.subject])).toEqual([["host@example.com", "[EV-01] ESCALATION [G004]"]]);

    const finals = mailer.bySubject(/Final headcount/);
    expect(finals.length).toBe(1);
    expect(finals[0].subject).toBe("[EV-01] Final headcount");
    expect(finals[0].to).toBe("host@example.com");
    expect(finals[0].attachments?.[0].filename).toBe("caterer-pack-EV-01.pdf");
    const body = finals[0].text;
    // Capacity 4: G001 (VIP, 1 seat) first, then G003 (2) by reply time = 3 seats; G005 (2) doesn't fit -> waitlisted.
    expect(body.split("\n").slice(0, 6)).toEqual([
      "G001 | ATTENDING | 1",
      "G002 | DECLINED | 0",
      "G003 | ATTENDING | 2",
      "G004 | NO_REPLY | 0",
      "G005 | WAITLISTED | 0",
      "G006 | DECLINED | 0",
    ]);
    expect(body).toContain("Total headcount: 3");
    expect(body).toContain("Vegetarian: 1");
    expect(body).toContain("No dietary requirement: 2");
    expect(body).not.toContain("Jain"); // waitlisted party isn't in the dietary count

    expect(mailer.to("g002@guests.in").length).toBe(1); // invite only
    expect(mailer.bySubject(/waitlist/).map((m) => m.to)).toEqual(["g005@guests.in"]);
    expect(mailer.bySubject(/confirmed/).map((m) => m.to).sort()).toEqual(["g001@guests.in", "g003@guests.in"]);

    // Ticking again does nothing new.
    const before = mailer.sent.length;
    advance(10);
    await tick();
    expect(mailer.sent.length).toBe(before);

    // A late reply is logged, not counted.
    const late = await simulateReply(runId, "G004", "Yes coming!");
    expect(late.outcome).toMatch(/closed/);
  });

  it("never emails a guest who opted out, and counts them as declined", async () => {
    const runId = await start([G("G001"), G("G002")]);
    await simulateReply(runId, "G001", "Please remove me from your list");
    advance(16);
    await tick();
    advance(15);
    await tick();
    expect(mailer.to("g001@guests.in").length).toBe(1);
    expect(mailer.to("g002@guests.in").length).toBe(3); // invite + 2 reminders
    advance(20);
    await tick();
    const final = mailer.bySubject(/Final headcount/)[0].text;
    expect(final).toMatch(/^G001 \| DECLINED \| 0$/m);
    expect(final).toMatch(/^G002 \| NO_REPLY \| 0$/m);
    expect(mailer.bySubject(/ESCALATION/).length).toBe(0); // G002 isn't a VIP
  });

  it("rejects a bad file, tells the host, and emails no guest", async () => {
    const res = await startRun({
      bytes: await buildWorkbook({ guests: [G("G001"), { guest_id: "G002", name: "No Email" }], event: sampleEvent() }),
      fileName: "bad.xlsx",
    });
    expect(res.status).toBe("REJECTED");
    expect(res.hostNotified).toBe(true);
    expect(mailer.sent.length).toBe(1);
    expect(mailer.sent[0].to).toBe("host@example.com");
    expect(mailer.sent[0].subject).toBe("[EV-01] Guest list problem - nothing has been sent to guests");
    expect(mailer.sent[0].text).toContain("Guest G002 (row 3) has no email address.");
  });

  it("with no host email, rejects without sending anything", async () => {
    const res = await startRun({ bytes: await buildWorkbook({ guests: [G("G001")], event: sampleEvent({ host_email: null }) }) });
    expect(res.status).toBe("REJECTED");
    expect(res.hostNotified).toBe(false);
    expect(mailer.sent.length).toBe(0);
  });

  it("check-only upload sends nothing", async () => {
    const res = await startRun({ bytes: await buildWorkbook({ guests: [G("G001")], event: sampleEvent() }), dryRun: true });
    expect(res.status).toBe("VALID_DRY_RUN");
    expect(res.preview?.subject).toMatch(/^\[EV-01\] /);
    expect(mailer.sent.length).toBe(0);
  });

  it("skips undeliverable addresses and handles bounces", async () => {
    const runId = await start([G("G001"), { guest_id: "G002", name: "Fake", email: "x@bounce.test", vip: "Yes" }]);
    expect(mailer.to("x@bounce.test").length).toBe(0);
    const invite = (await getRunView(runId))!.messages.find((m) => m.toAddr === "g001@guests.in")!;
    expect(await handleBounce(invite.providerId!, "mailbox full", "bounce")).toBe("marked undeliverable");
    advance(16);
    await tick();
    expect(mailer.to("g001@guests.in").length).toBe(1); // no reminder after bounce
    advance(40);
    await tick();
    const final = mailer.bySubject(/Final headcount/)[0].text;
    expect(final).toMatch(/G001 \| NO_REPLY \| 0/);
    expect(mailer.bySubject(/ESCALATION \[G002\]/).length).toBe(1);
  });

  it("reads a forwarded Gmail bounce notice and stops emailing that guest", async () => {
    const runId = await start([G("G001"), G("G002")]);
    const marked = await handleBounceNotice(
      "Address not found\n\nYour message wasn't delivered to g002@guests.in because the address couldn't be found.",
    );
    expect(marked).toEqual([`G002@${runId}`]);
    advance(16);
    await tick();
    expect(mailer.to("g002@guests.in").length).toBe(1); // invite only, no reminder
    expect(mailer.to("g001@guests.in").length).toBe(2);
  });

  it("matches replies by sender when there is no token, and ignores duplicates", async () => {
    const runId = await start([G("G001")]);
    const r1 = await handleReply({ fromAddr: "g001@guests.in", subject: "Re: [EV-01] You're invited", text: "Yes!", providerId: "p1" });
    expect(r1).toMatchObject({ matched: true, runId, guestId: "G001" });
    const r2 = await handleReply({ fromAddr: "g001@guests.in", subject: "Re: [EV-01] You're invited", text: "Yes!", providerId: "p1" });
    expect(r2.duplicate).toBe(true);
    const r3 = await handleReply({ fromAddr: "stranger@nowhere.in", text: "hi", providerId: "p2" });
    expect(r3.matched).toBe(false);
  });

  it("keeps an earlier yes when a later reply is just 'thanks'", async () => {
    const runId = await start([G("G001")]);
    await simulateReply(runId, "G001", "Yes, +1");
    await simulateReply(runId, "G001", "Thanks!");
    expect(mailer.bySubject(/Quick check/).length).toBe(0);
    advance(50);
    await tick();
    expect(mailer.bySubject(/Final headcount/)[0].text).toMatch(/G001 \| ATTENDING \| 2/);
  });

  it("retries the final email if it fails", async () => {
    await start([G("G001")]);
    advance(50);
    mailer.failNext = 2; // the close attempt and the same tick's first retry both fail
    await tick();
    expect(mailer.bySubject(/Final headcount/).length).toBe(0);
    await tick(); // next check retries and succeeds
    expect(mailer.bySubject(/Final headcount/).length).toBe(1);
    await tick(); // and never sends it twice
    expect(mailer.bySubject(/Final headcount/).length).toBe(1);
  });
});
