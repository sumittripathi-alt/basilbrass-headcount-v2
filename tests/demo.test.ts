import { beforeEach, describe, expect, it } from "vitest";
import { resetDbForTests } from "@/lib/db";
import { resetDeps, setDeps } from "@/lib/deps";
import { TestMailer } from "@/lib/mail";
import { NoScheduler } from "@/lib/scheduler";
import { readWithRules } from "@/lib/ai/rules";
import { capPlusOnes } from "@/lib/ai/read-reply";
import { closeRun, getRunView, simulateReply, startRun } from "@/lib/engine";
import { DEMO_FILE, DEMO_FOLLOW_UP, DEMO_GUESTS, demoWorkbook } from "@/lib/demo";

let mailer: TestMailer;
beforeEach(() => {
  process.env.DB_MEMORY = "1";
  delete process.env.SKIP_RESERVED_DOMAINS; // production default: test addresses are never emailed
  resetDbForTests();
  resetDeps();
  mailer = new TestMailer();
  setDeps({
    now: () => new Date("2026-12-01T10:00:00Z"),
    mailer,
    scheduler: new NoScheduler(),
    readReply: async (text, ctx) => capPlusOnes(readWithRules(text, ctx), ctx),
    checkDeliverable: async () => ({ ok: false, reason: "reserved" }),
  });
});

describe("guided demo", () => {
  it("runs the whole story without emailing any sample guest", async () => {
    const res = await startRun({ bytes: await demoWorkbook("host@example.com"), fileName: DEMO_FILE, demo: true });
    expect(res.status).toBe("STARTED");
    const runId = res.runId!;
    for (const g of DEMO_GUESTS) if (g.reply) await simulateReply(runId, String(g.guest_id), g.reply);
    await simulateReply(runId, DEMO_FOLLOW_UP.guestId, DEMO_FOLLOW_UP.reply);
    await closeRun(runId, { force: true });
    const view = await getRunView(runId);
    const report = view!.run.finalReport!;
    expect(report).toMatch(/^G001 \| ATTENDING \| 2$/m);
    expect(report).toMatch(/^G002 \| ATTENDING \| 1$/m);
    expect(report).toMatch(/^G003 \| DECLINED \| 0$/m);
    expect(report).toMatch(/^G004 \| NO_REPLY \| 0$/m);
    expect(report).toMatch(/^G005 \| DECLINED \| 0$/m);
    expect(report).toMatch(/^G006 \| DECLINED \| 0$/m);
    expect(report).toMatch(/^G007 \| ATTENDING \| 3$/m);
    expect(report).toMatch(/^G008 \| WAITLISTED \| 0$/m);
    expect(report).toMatch(/Total headcount: 6/);
    expect(mailer.sent.filter((m) => m.to.endsWith("@example.com")).length).toBe(0); // nothing actually sent to test addresses
    expect(view!.messages.some((m) => m.kind === "escalation")).toBe(true);
  });
});
