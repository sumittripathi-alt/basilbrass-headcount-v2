import { beforeEach, describe, expect, it } from "vitest";
import { getDb, resetDbForTests } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { resetDeps, setDeps } from "@/lib/deps";
import { TestMailer } from "@/lib/mail";
import { NoScheduler } from "@/lib/scheduler";
import { readWithRules } from "@/lib/ai/rules";
import { capPlusOnes, MAX_AUTO_PLUS_ONES } from "@/lib/ai/read-reply";
import { getRunView, simulateReply, startRun, tick, MAX_EMAILS_PER_GUEST } from "@/lib/engine";
import { buildWorkbook, sampleEvent, type WbGuest } from "@/lib/workbook";

let clock: Date;
let mailer: TestMailer;
const advance = (min: number) => (clock = new Date(clock.getTime() + min * 60_000));

beforeEach(() => {
  process.env.DB_MEMORY = "1";
  process.env.SKIP_RESERVED_DOMAINS = "false";
  delete process.env.UPLOAD_HOURLY_LIMIT;
  resetDbForTests();
  resetDeps();
  clock = new Date("2026-12-01T10:00:00Z");
  mailer = new TestMailer();
  setDeps({
    now: () => clock,
    mailer,
    scheduler: new NoScheduler(),
    readReply: async (text, ctx) => capPlusOnes(readWithRules(text, ctx), ctx),
    checkDeliverable: async () => ({ ok: true }),
  });
});

const G = (id: string, vip = "No"): WbGuest => ({ guest_id: id, name: `Guest ${id}`, email: `${id.toLowerCase()}@guests.in`, vip });
const file = (guests: WbGuest[], ev = {}) => buildWorkbook({ guests, event: sampleEvent(ev) });

describe("guardrails", () => {
  it("asks to confirm an unusually large party instead of reserving the seats, and accepts it after clarification", () => {
    const big = readWithRules("Yes, coming with 6 colleagues", {});
    expect(big.plusOnes).toBeGreaterThan(MAX_AUTO_PLUS_ONES);
    expect(capPlusOnes(big, {}).intent).toBe("unclear");
    expect(capPlusOnes(big, { afterClarify: true }).intent).toBe("yes");
    const small = readWithRules("Yes, will bring my wife", {});
    expect(capPlusOnes(small, {})).toEqual(small);
  });

  it("flags a waitlisted VIP and a VIP who stayed unclear in the final email, without changing the guest lines", async () => {
    const res = await startRun({ bytes: await file([G("G001", "Yes"), G("G002", "Yes"), G("G003", "Yes")], { venue_capacity: 2 }) });
    const runId = res.runId!;
    await simulateReply(runId, "G001", "Yes, coming with my wife");
    await simulateReply(runId, "G002", "Yes, just me");
    await simulateReply(runId, "G003", "maybe, let me check");
    advance(60);
    await tick();
    const final = mailer.bySubject(/Final headcount/)[0].text;
    expect(final).toMatch(/^G001 \| ATTENDING \| 2$/m);
    expect(final).toMatch(/^G002 \| WAITLISTED \| 0$/m);
    expect(final).toMatch(/^G003 \| DECLINED \| 0$/m);
    expect(final).toMatch(/VIPs on the waitlist \(venue full\): G002/);
    expect(final).toMatch(/G003 \(VIP\) was still unclear/);
  });

  it("never sends a guest more emails than the rules allow, even if the records say otherwise", async () => {
    const res = await startRun({ bytes: await file([G("G001")]) });
    const view = await getRunView(res.runId!);
    const g = view!.guests[0];
    const db = await getDb();
    // Pretend a bug already sent this guest the maximum.
    for (let i = 1; i < MAX_EMAILS_PER_GUEST; i++)
      await db.insert(messages).values({ runId: res.runId!, guestRowId: g.id, direction: "out", kind: "reminder", toAddr: g.email, subject: "x", body: "x", status: "sent", createdAt: clock });
    advance(16);
    await tick(); // reminder 1 would be the 6th email
    expect(mailer.to("g001@guests.in").length).toBe(1); // only the invite
    const after = await getRunView(res.runId!);
    expect(after!.activity.some((a) => a.kind === "email_cap")).toBe(true);
  });

  it("caps live uploads per hour but never blocks a check-only upload", async () => {
    process.env.UPLOAD_HOURLY_LIMIT = "1";
    expect((await startRun({ bytes: await file([G("G001")]) })).status).toBe("STARTED");
    const second = await startRun({ bytes: await file([G("G001")], { event_id: "EV-02" }) });
    expect(second.status).toBe("RATE_LIMITED");
    expect(mailer.sent.length).toBe(1); // nothing sent for the blocked upload
    expect((await startRun({ bytes: await file([G("G001")]), dryRun: true })).status).toBe("VALID_DRY_RUN");
  });

  it("warns when the same event already has RSVPs open", async () => {
    await startRun({ bytes: await file([G("G001")]) });
    const again = await startRun({ bytes: await file([G("G001")]), dryRun: true });
    expect(again.warnings.join(" ")).toMatch(/already has RSVPs open/);
  });
});

describe("final email is sent exactly once", () => {
  it("a check that runs while the window is being closed does not send a second final email", async () => {
    const res = await startRun({ bytes: await file([G("G001")], { rsvp_window_minutes: 10, reminder_gap_minutes: 5 }) });
    advance(11);
    // Two checks at the same moment (e.g. the QStash timer and an open event page).
    await Promise.all([tick({ runId: res.runId! }), tick({ runId: res.runId! })]);
    await tick();
    expect(mailer.bySubject(/Final headcount/).length).toBe(1);
  });
});
