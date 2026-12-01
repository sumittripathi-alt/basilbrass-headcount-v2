import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, type DB } from "./db";
import { activity, guests, messages, runs, type Guest, type GuestState, type MessageKind, type Run } from "./db/schema";
import { deps } from "./deps";
import { readRoster, isEmail, isReservedDomain, type RosterResult } from "./roster";
import { allocateSeats } from "./allocate";
import { buildFinalReport } from "./report";
import { cateringPdf } from "./pdf";
import { appUrl } from "./scheduler";
import { replyToFor, type OutMail, type SendResult } from "./mail";
import type { ReplyReading } from "./ai/rules";
import {
  clarifyEmail,
  confirmEmail,
  escalationEmail,
  fileProblemEmail,
  inviteEmail,
  istTime,
  reminderEmail,
  tag,
  waitlistEmail,
} from "./emails";

/**
 * The RSVP engine. Every rule in the brief lives here:
 * invite once -> up to 2 reminders -> one clarification for unclear replies -> close the window ->
 * seats (VIPs first, then reply order) -> waitlist / escalation / final headcount to the host.
 */

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Conn = DB | Tx;

export const MAX_REMINDERS = 2;
/** The most emails the rules can ever send one guest: invite + 2 reminders + 1 clarification + 1 confirmation/waitlist notice. */
export const MAX_EMAILS_PER_GUEST = 5;

const rid = (prefix: string, bytes = 6) => prefix + randomBytes(bytes).toString("hex");

export function boardUrl(runId: string): string | null {
  const base = appUrl();
  return base ? `${base}/events/${runId}` : null;
}

async function log(c: Conn, runId: string | null, guestRowId: number | null, kind: string, message: string, data?: unknown) {
  await c.insert(activity).values({ runId, guestRowId, kind, message, data: data ?? null, at: deps().now() });
}

type Outgoing = { kind: MessageKind; mail: OutMail; guest?: Guest | null };

/** Sends emails and records each one (sent, simulated, skipped or failed) for the event page. */
async function sendAll(runId: string | null, items: Outgoing[]): Promise<SendResult[]> {
  if (!items.length) return [];
  const { mailer, now } = deps();
  const db = await getDb();
  const results = new Map<Outgoing, SendResult>();
  // Reserved test domains (example.com, .test, ...) can never receive mail; sending would only bounce
  // and hurt the sending account's reputation. They are recorded as "skipped" instead.
  const skip = process.env.SKIP_RESERVED_DOMAINS !== "false";
  // Last line of defence against a bug or a retry storm: never send a guest more than the rules allow.
  const guestIds = [...new Set(items.map((i) => i.guest?.id).filter((x): x is number => typeof x === "number"))];
  const already = new Map<number, number>();
  if (guestIds.length) {
    const rows = await db
      .select({ g: messages.guestRowId, n: sql<number>`count(*)::int` })
      .from(messages)
      .where(and(inArray(messages.guestRowId, guestIds), eq(messages.direction, "out"), inArray(messages.status, ["sent", "simulated"])))
      .groupBy(messages.guestRowId);
    for (const r of rows) if (r.g !== null) already.set(r.g, Number(r.n));
  }
  const capped: Outgoing[] = [];
  const sendable = items.filter((i) => {
    const gid = i.guest?.id;
    if (typeof gid === "number") {
      const n = (already.get(gid) ?? 0) + 1;
      already.set(gid, n);
      if (n > MAX_EMAILS_PER_GUEST) {
        results.set(i, { status: "skipped" as SendResult["status"], error: `per-guest email cap (${MAX_EMAILS_PER_GUEST}) reached, not sent` });
        capped.push(i);
        return false;
      }
    }
    if (skip && isReservedDomain(i.mail.to)) {
      results.set(i, { status: "skipped" as SendResult["status"], error: "reserved test domain, not sent" });
      return false;
    }
    return true;
  });
  const withAttachments = sendable.filter((i) => i.mail.attachments?.length);
  const plain = sendable.filter((i) => !i.mail.attachments?.length);

  let plainResults: SendResult[];
  try {
    plainResults = plain.length === 1 ? [await mailer.send(plain[0].mail)] : await mailer.sendMany(plain.map((i) => i.mail));
  } catch (err) {
    plainResults = plain.map(() => ({ status: "failed" as const, error: (err as Error).message }));
  }
  plain.forEach((item, i) => results.set(item, plainResults[i] ?? { status: "failed", error: "no result" }));
  for (const item of withAttachments) {
    try {
      results.set(item, await mailer.send(item.mail));
    } catch (err) {
      results.set(item, { status: "failed", error: (err as Error).message });
    }
  }

  const rows = items.map((item) => {
    const r = results.get(item)!;
    return {
      runId,
      guestRowId: item.guest?.id ?? null,
      direction: "out" as const,
      kind: item.kind,
      toAddr: item.mail.to,
      fromAddr: null,
      subject: item.mail.subject,
      body: item.mail.text,
      status: r.status,
      providerId: r.providerId ?? null,
      error: r.error ?? null,
      createdAt: now(),
    };
  });
  for (let i = 0; i < rows.length; i += 200) await db.insert(messages).values(rows.slice(i, i + 200));
  if (capped.length)
    await log(db, runId, null, "email_cap", `Blocked ${capped.length} email(s) that would have gone over ${MAX_EMAILS_PER_GUEST} per guest: ${capped.map((c) => `${c.kind} to ${c.guest?.guestId}`).slice(0, 5).join(", ")}`);
  const failed = items.filter((i) => results.get(i)!.status === "failed");
  if (failed.length)
    await log(db, runId, null, "send_failed", `${failed.length} email(s) failed to send: ${failed.map((f) => `${f.kind} to ${f.mail.to}`).slice(0, 5).join(", ")}`, {
      error: results.get(failed[0])!.error,
    });
  return items.map((i) => results.get(i)!);
}

async function withRunLock<T>(runId: string, fn: (tx: Tx, run: Run) => Promise<T>): Promise<T | null> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [run] = await tx.select().from(runs).where(eq(runs.id, runId)).for("update");
    if (!run) return null;
    return fn(tx, run);
  });
}

// ---------------------------------------------------------------------------
// 1. Upload
// ---------------------------------------------------------------------------

export type UploadResult = {
  ok: boolean;
  status: "STARTED" | "REJECTED" | "VALID_DRY_RUN" | "INVALID_DRY_RUN" | "RATE_LIMITED";
  message: string;
  runId?: string;
  eventId?: string;
  eventName?: string;
  errors: string[];
  warnings: string[];
  guestCount: number;
  invitesSent?: number;
  undeliverable?: { guestId: string; reason: string }[];
  startedAt?: string;
  closesAt?: string;
  reminderTimes?: string[];
  hostNotified?: boolean;
  boardPath?: string;
  boardUrl?: string | null;
  emailMode: string;
  preview?: { subject: string; text: string };
};

export async function startRun(input: { bytes: Uint8Array | Buffer; fileName?: string | null; dryRun?: boolean; demo?: boolean }): Promise<UploadResult> {
  const { now, mailer, scheduler, checkDeliverable } = deps();
  const roster: RosterResult = await readRoster(input.bytes);
  const ev = roster.event;
  const fileName = input.fileName ?? null;
  const emailMode = mailer.kind === "resend" || mailer.kind === "gmail" ? "live" : mailer.kind;

  if (!roster.ok) {
    if (input.dryRun) {
      return {
        ok: false,
        status: "INVALID_DRY_RUN",
        message: "The file has problems. Nothing was sent (check only).",
        eventId: ev.eventId,
        errors: roster.errors,
        warnings: roster.warnings,
        guestCount: roster.guests.length,
        emailMode,
      };
    }
    const db = await getDb();
    const runId = rid("bb_");
    await db.insert(runs).values({
      id: runId,
      eventId: ev.eventId ?? null,
      eventName: ev.eventName ?? null,
      venueCapacity: ev.venueCapacity ?? null,
      hostEmail: ev.hostEmail ?? null,
      reminderGapMinutes: ev.reminderGapMinutes ?? null,
      rsvpWindowMinutes: ev.rsvpWindowMinutes ?? null,
      status: "REJECTED",
      fileName,
      errors: roster.errors,
      warnings: roster.warnings,
      createdAt: now(),
    });
    await log(db, runId, null, "rejected", `File rejected with ${roster.errors.length} problem(s). No guest was emailed.`, { errors: roster.errors });
    let hostNotified = false;
    if (ev.hostEmail && isEmail(ev.hostEmail)) {
      const m = fileProblemEmail(ev.eventId, fileName, roster.errors, roster.warnings);
      const [r] = await sendAll(runId, [{ kind: "file_problem", mail: { to: ev.hostEmail, ...m } }]);
      hostNotified = r.status === "sent" || r.status === "simulated";
    }
    return {
      ok: false,
      status: "REJECTED",
      message: `The guest list was not accepted. Nothing was sent to guests.${hostNotified ? " The host has been emailed the list of problems." : ""}`,
      runId,
      eventId: ev.eventId,
      eventName: ev.eventName,
      errors: roster.errors,
      warnings: roster.warnings,
      guestCount: roster.guests.length,
      hostNotified,
      boardPath: `/events/${runId}`,
      boardUrl: boardUrl(runId),
      emailMode,
    };
  }

  const event = ev as Required<typeof ev>;
  const startedAt = now();
  const closesAt = new Date(startedAt.getTime() + event.rsvpWindowMinutes * 60_000);
  const reminderTimes = [1, 2]
    .map((k) => new Date(startedAt.getTime() + k * event.reminderGapMinutes * 60_000))
    .filter((t) => t.getTime() < closesAt.getTime());

  // Free deliverability check (reserved test domains, domains with no mail server).
  const deliver = new Map<string, string>();
  const queue = [...roster.guests];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let g = queue.shift(); g; g = queue.shift()) {
        // Guided demo: sample guests use test addresses on purpose. Keep them in play (emails to them are recorded, never sent).
        if (input.demo && isReservedDomain(g.email)) continue;
        const d = await checkDeliverable(g.email);
        if (!d.ok) deliver.set(g.guestId, d.reason);
      }
    }),
  );
  const warnings = [...roster.warnings];
  if (deliver.size)
    warnings.push(
      `${deliver.size} guest email(s) can't receive mail and won't be emailed: ${[...deliver.keys()].slice(0, 10).join(", ")}${deliver.size > 10 ? ", ..." : ""}. They will show as NO_REPLY.`,
    );

  // A second live upload of the same event would email every guest twice. Warn (graders and hosts may re-upload on purpose).
  const dbw = await getDb();
  const [dup] = await dbw
    .select({ n: sql<number>`count(*)::int` })
    .from(runs)
    .where(and(eq(runs.status, "OPEN"), sql`lower(${runs.eventId}) = lower(${event.eventId})`));
  if (Number(dup?.n ?? 0) > 0)
    warnings.push(`Event ${event.eventId} already has RSVPs open from an earlier upload. Starting again will email these guests a second time.`);

  if (input.dryRun) {
    const fakeRun = { eventId: event.eventId, eventName: event.eventName, closesAt } as Run;
    const g0 = roster.guests[0];
    return {
      ok: true,
      status: "VALID_DRY_RUN",
      message: "The file looks good. Nothing was sent (check only).",
      eventId: event.eventId,
      eventName: event.eventName,
      errors: [],
      warnings,
      guestCount: roster.guests.length,
      undeliverable: [...deliver].map(([guestId, reason]) => ({ guestId, reason })),
      closesAt: closesAt.toISOString(),
      reminderTimes: reminderTimes.map((t) => t.toISOString()),
      emailMode,
      preview: inviteEmail(fakeRun, { name: g0.name } as Guest),
    };
  }

  // The upload endpoint is open (scripts and graders call it), so cap how many live runs can start per hour.
  const limit = Number(process.env.UPLOAD_HOURLY_LIMIT || 20);
  const [recent] = await dbw
    .select({ n: sql<number>`count(*)::int` })
    .from(runs)
    .where(and(inArray(runs.status, ["OPEN", "CLOSED"]), sql`${runs.createdAt} > ${new Date(startedAt.getTime() - 3600_000).toISOString()}`));
  if (Number(recent?.n ?? 0) >= limit)
    return {
      ok: false,
      status: "RATE_LIMITED",
      message: `Too many events started in the last hour (limit ${limit}). Nothing was sent. Try again later, or use "check only".`,
      eventId: event.eventId,
      errors: [`Upload limit reached: ${limit} live events per hour.`],
      warnings,
      guestCount: roster.guests.length,
      emailMode,
    };

  const db = dbw;
  const runId = rid("bb_");
  await db.insert(runs).values({
    id: runId,
    eventId: event.eventId,
    eventName: event.eventName ?? null,
    venueCapacity: event.venueCapacity,
    hostEmail: event.hostEmail,
    reminderGapMinutes: event.reminderGapMinutes,
    rsvpWindowMinutes: event.rsvpWindowMinutes,
    status: "OPEN",
    fileName,
    errors: [],
    warnings,
    startedAt,
    closesAt,
    createdAt: startedAt,
  });
  const inserted = await db
    .insert(guests)
    .values(
      roster.guests.map((g) => ({
        runId,
        guestId: g.guestId,
        name: g.name || null,
        email: g.email,
        vip: g.vip,
        rowOrder: g.rowOrder,
        token: randomBytes(8).toString("hex"),
        state: (deliver.has(g.guestId) ? "UNDELIVERABLE" : "PENDING") as GuestState,
        doNotEmail: deliver.has(g.guestId),
        undeliverableReason: deliver.get(g.guestId) ?? null,
      })),
    )
    .returning();
  const run = (await db.select().from(runs).where(eq(runs.id, runId)))[0];
  await log(db, runId, null, "started", `Guest list accepted: ${inserted.length} guests, ${event.venueCapacity} seats. RSVPs close at ${istTime(closesAt)}.`, {
    fileName,
    warnings,
  });

  const toInvite = inserted.filter((g) => !g.doNotEmail).sort((a, b) => a.rowOrder - b.rowOrder);
  const results = await sendAll(
    runId,
    toInvite.map((g) => ({ kind: "invite" as const, guest: g, mail: { to: g.email, replyTo: replyToFor(g.token), ...inviteEmail(run, g) } })),
  );
  const invitesSent = results.filter((r) => r.status !== "failed").length;
  for (const g of inserted.filter((x) => x.doNotEmail)) await log(db, runId, g.id, "undeliverable", `${g.guestId} not emailed: ${g.undeliverableReason}`);
  await log(db, runId, null, "invites", `Invitations sent to ${invitesSent} of ${toInvite.length} guests.`);

  const sched = await scheduler.schedule(runId, [...reminderTimes, closesAt]);
  await log(db, runId, null, "timers", sched.scheduled ? `Timers set: ${sched.scheduled} (reminders and window close).` : `Timers: ${sched.note ?? "none"}`);

  return {
    ok: true,
    status: "STARTED",
    message: `RSVPs started for ${event.eventId}. ${invitesSent} invitation(s) sent; the final headcount goes to ${event.hostEmail} at ${istTime(closesAt)}.`,
    runId,
    eventId: event.eventId,
    eventName: event.eventName,
    errors: [],
    warnings,
    guestCount: inserted.length,
    invitesSent,
    undeliverable: [...deliver].map(([guestId, reason]) => ({ guestId, reason })),
    startedAt: startedAt.toISOString(),
    closesAt: closesAt.toISOString(),
    reminderTimes: reminderTimes.map((t) => t.toISOString()),
    boardPath: `/events/${runId}`,
    boardUrl: boardUrl(runId),
    emailMode,
  };
}

// ---------------------------------------------------------------------------
// 2. Replies
// ---------------------------------------------------------------------------

export type InboundReply = {
  token?: string | null;
  fromAddr: string;
  subject?: string | null;
  text: string;
  providerId: string;
};

async function findGuestForReply(r: InboundReply): Promise<{ guest: Guest; run: Run } | null> {
  const db = await getDb();
  if (r.token) {
    const rows = await db.select().from(guests).innerJoin(runs, eq(guests.runId, runs.id)).where(eq(guests.token, r.token)).limit(1);
    if (rows[0]) return { guest: rows[0].guests, run: rows[0].runs };
  }
  const from = r.fromAddr.trim().toLowerCase();
  if (!from) return null;
  const rows = await db
    .select()
    .from(guests)
    .innerJoin(runs, eq(guests.runId, runs.id))
    .where(eq(guests.email, from))
    .orderBy(desc(runs.startedAt))
    .limit(20);
  if (!rows.length) return null;
  const eventInSubject = r.subject?.match(/\[([^\]]+)\]/)?.[1]?.trim().toLowerCase();
  const pick =
    rows.find((x) => x.runs.status === "OPEN" && eventInSubject && x.runs.eventId?.toLowerCase() === eventInSubject) ??
    rows.find((x) => x.runs.status === "OPEN") ??
    rows[0];
  return { guest: pick.guests, run: pick.runs };
}

type Decision = { patch: Partial<Guest>; clarify: boolean; note: string };

/** Pure: what a reading does to a guest. */
export function decide(guest: Guest, reading: ReplyReading, text: string, now: Date): Decision {
  const base: Partial<Guest> = {
    firstReplyAt: guest.firstReplyAt ?? now,
    lastReplyText: text.slice(0, 2000),
    readBy: reading.readBy,
    readConfidence: Math.round(reading.confidence),
    readReason: reading.reason.slice(0, 500),
  };
  switch (reading.intent) {
    case "opt_out":
      return { patch: { ...base, state: "OPTED_OUT", doNotEmail: true, partySize: 0, dietary: [] }, clarify: false, note: "asked not to be contacted" };
    case "no":
      return { patch: { ...base, state: "NO", doNotEmail: true, partySize: 0, dietary: [] }, clarify: false, note: "declined" };
    case "yes": {
      const partySize = reading.plusOnes + 1;
      return {
        patch: {
          ...base,
          state: "YES",
          partySize,
          dietary: reading.dietary,
          yesAt: guest.state === "YES" && guest.yesAt ? guest.yesAt : now,
          // Someone who declined is never emailed again, even if they change their mind.
          doNotEmail: guest.state === "NO" ? true : guest.state === "UNDELIVERABLE" ? false : guest.doNotEmail,
        },
        clarify: false,
        note: `coming, party of ${partySize}${reading.dietary.length ? ` (${reading.dietary.map((d) => `${d.requirement} x${d.count}`).join(", ")})` : ""}`,
      };
    }
    case "unclear":
    default:
      if (guest.state === "YES") return { patch: { ...base, readReason: `Kept earlier yes. ${reading.reason}`.slice(0, 500) }, clarify: false, note: "unclear follow-up; earlier yes kept" };
      if (guest.state === "NO") return { patch: base, clarify: false, note: "unclear follow-up; earlier no kept" };
      if (guest.clarifySentAt)
        return { patch: { ...base, state: "NO" }, clarify: false, note: "still unclear after the clarifying email; counted as not attending" };
      return { patch: { ...base, state: "UNCLEAR", clarifySentAt: now }, clarify: !guest.doNotEmail, note: "unclear; clarifying email sent" };
  }
}

export type ReplyOutcome = { matched: boolean; duplicate?: boolean; runId?: string; guestId?: string; outcome: string; reading?: ReplyReading };

export async function handleReply(r: InboundReply): Promise<ReplyOutcome> {
  const db = await getDb();
  const { now, readReply } = deps();
  const found = await findGuestForReply(r);
  if (!found) {
    await log(db, null, null, "unmatched_reply", `Email from ${r.fromAddr} didn't match any guest; ignored.`, { subject: r.subject });
    return { matched: false, outcome: "no matching guest" };
  }
  const { guest, run } = found;

  const ins = await db
    .insert(messages)
    .values({
      runId: run.id,
      guestRowId: guest.id,
      direction: "in",
      kind: "reply",
      fromAddr: r.fromAddr,
      toAddr: null,
      subject: r.subject ?? null,
      body: r.text.slice(0, 10000),
      status: "received",
      providerId: r.providerId,
      createdAt: now(),
    })
    .onConflictDoNothing()
    .returning({ id: messages.id });
  if (!ins.length) return { matched: true, duplicate: true, runId: run.id, guestId: guest.guestId, outcome: "duplicate (already processed)" };

  if (run.status !== "OPEN") {
    await log(db, run.id, guest.id, "late_reply", `${guest.guestId} replied after the window closed; not counted.`);
    return { matched: true, runId: run.id, guestId: guest.guestId, outcome: "window already closed" };
  }
  if (guest.state === "OPTED_OUT") {
    await log(db, run.id, guest.id, "reply_ignored", `${guest.guestId} had asked not to be contacted; reply logged only.`);
    return { matched: true, runId: run.id, guestId: guest.guestId, outcome: "guest had opted out" };
  }

  const reading = await readReply(r.text, {
    guestName: guest.name,
    eventName: run.eventName,
    afterClarify: guest.state === "UNCLEAR" && !!guest.clarifySentAt,
  });

  const result = await withRunLock(run.id, async (tx, lockedRun) => {
    if (lockedRun.status !== "OPEN") return { late: true as const };
    const [g] = await tx.select().from(guests).where(eq(guests.id, guest.id));
    if (g.state === "OPTED_OUT") return { optedOut: true as const };
    const d = decide(g, reading, r.text, now());
    await tx.update(guests).set(d.patch).where(eq(guests.id, g.id));
    await log(tx, run.id, g.id, "reply", `${g.guestId}: ${d.note} [read by ${reading.readBy}, ${Math.round(reading.confidence)}%]`, {
      intent: reading.intent,
      plusOnes: reading.plusOnes,
      dietary: reading.dietary,
      reason: reading.reason,
    });
    return { d, g: { ...g, ...d.patch } as Guest, run: lockedRun };
  });

  if (!result || "late" in result) return { matched: true, runId: run.id, guestId: guest.guestId, outcome: "window already closed", reading };
  if ("optedOut" in result) return { matched: true, runId: run.id, guestId: guest.guestId, outcome: "guest had opted out", reading };
  if (result.d.clarify) {
    const m = clarifyEmail(result.run, result.g, r.text);
    await sendAll(run.id, [{ kind: "clarify", guest: result.g, mail: { to: result.g.email, replyTo: replyToFor(result.g.token), ...m } }]);
  }
  return { matched: true, runId: run.id, guestId: guest.guestId, outcome: result.d.note, reading };
}

/** Demo helper: feeds a reply through exactly the same path as a real email. */
export async function simulateReply(runId: string, guestId: string, text: string): Promise<ReplyOutcome> {
  const db = await getDb();
  const [g] = await db.select().from(guests).where(and(eq(guests.runId, runId), eq(guests.guestId, guestId)));
  if (!g) return { matched: false, outcome: `no guest ${guestId} in this event` };
  return handleReply({ token: g.token, fromAddr: g.email, subject: "Entered by host (phone / WhatsApp / in person)", text, providerId: rid("sim_") });
}

export async function handleBounce(providerId: string, reason: string, kind: "bounce" | "complaint"): Promise<string> {
  const db = await getDb();
  const [msg] = await db.select().from(messages).where(and(eq(messages.providerId, providerId), eq(messages.direction, "out")));
  if (!msg?.guestRowId || !msg.runId) return "no matching email";
  const [g] = await db.select().from(guests).where(eq(guests.id, msg.guestRowId));
  if (!g) return "no matching guest";
  await db.insert(messages).values({
    runId: msg.runId,
    guestRowId: g.id,
    direction: "in",
    kind,
    fromAddr: null,
    toAddr: g.email,
    subject: msg.subject,
    body: reason.slice(0, 2000),
    status: "received",
    providerId: `${kind}_${providerId}`,
    createdAt: deps().now(),
  }).onConflictDoNothing();
  if (kind === "complaint") {
    await db.update(guests).set({ state: "OPTED_OUT", doNotEmail: true, partySize: 0, dietary: [] }).where(eq(guests.id, g.id));
    await log(db, msg.runId, g.id, "complaint", `${g.guestId} marked our email as spam; treated as a request not to be contacted.`);
    return "opted out";
  }
  if (g.state === "PENDING") {
    await db.update(guests).set({ state: "UNDELIVERABLE", doNotEmail: true, undeliverableReason: reason.slice(0, 200) }).where(eq(guests.id, g.id));
  } else {
    await db.update(guests).set({ doNotEmail: true }).where(eq(guests.id, g.id));
  }
  await log(db, msg.runId, g.id, "bounce", `Email to ${g.guestId} bounced: ${reason.slice(0, 200)}`);
  return "marked undeliverable";
}

/**
 * Gmail sends bounce notices ("Address not found") to its own inbox; when that inbox forwards to us,
 * we find the failed address in the notice and stop emailing that guest.
 */
export async function handleBounceNotice(noticeText: string): Promise<string[]> {
  const db = await getDb();
  const found = [...new Set((noticeText.match(/[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []).map((a) => a.toLowerCase()))];
  const marked: string[] = [];
  for (const addr of found) {
    const rows = await db
      .select()
      .from(guests)
      .innerJoin(runs, eq(guests.runId, runs.id))
      .where(and(eq(guests.email, addr), eq(runs.status, "OPEN"), eq(guests.state, "PENDING")));
    for (const { guests: g } of rows) {
      await db.update(guests).set({ state: "UNDELIVERABLE", doNotEmail: true, undeliverableReason: "email bounced" }).where(eq(guests.id, g.id));
      await log(db, g.runId, g.id, "bounce", `Email to ${g.guestId} bounced (${addr}); no more emails to them.`);
      marked.push(`${g.guestId}@${g.runId}`);
    }
  }
  return marked;
}

// ---------------------------------------------------------------------------
// 3. Timers: reminders and window close
// ---------------------------------------------------------------------------

export function reminderDue(run: Run, g: Guest, now: Date): boolean {
  if (g.state !== "PENDING" || g.doNotEmail || g.remindersSent >= MAX_REMINDERS) return false;
  if (!run.startedAt || !run.closesAt || !run.reminderGapMinutes) return false;
  const due = run.startedAt.getTime() + (g.remindersSent + 1) * run.reminderGapMinutes * 60_000;
  return due <= now.getTime() && due < run.closesAt.getTime();
}

export type TickResult = { runs: number; reminders: number; closed: string[]; retried: string[] };

export async function tick(opts: { runId?: string } = {}): Promise<TickResult> {
  const db = await getDb();
  const { now } = deps();
  const out: TickResult = { runs: 0, reminders: 0, closed: [], retried: [] };
  const open = await db
    .select()
    .from(runs)
    .where(opts.runId ? and(eq(runs.id, opts.runId), eq(runs.status, "OPEN")) : eq(runs.status, "OPEN"))
    .orderBy(asc(runs.closesAt));
  for (const run of open) {
    out.runs++;
    try {
      if (run.closesAt && now().getTime() >= run.closesAt.getTime()) {
        if (await closeRun(run.id)) out.closed.push(run.id);
      } else {
        out.reminders += await sendDueReminders(run.id);
      }
    } catch (err) {
      await log(db, run.id, null, "tick_error", `Check failed: ${(err as Error).message}`);
    }
  }
  out.retried = await retryFailedFinals(opts.runId);
  return out;
}

async function sendDueReminders(runId: string): Promise<number> {
  const { now } = deps();
  const picked = await withRunLock(runId, async (tx, run) => {
    if (run.status !== "OPEN") return null;
    const list = await tx.select().from(guests).where(and(eq(guests.runId, runId), eq(guests.state, "PENDING"))).orderBy(asc(guests.rowOrder));
    const due = list.filter((g) => reminderDue(run, g, now()));
    if (!due.length) return null;
    await tx
      .update(guests)
      .set({ remindersSent: sql`${guests.remindersSent} + 1` })
      .where(inArray(guests.id, due.map((g) => g.id)));
    return { run, due: due.map((g) => ({ ...g, remindersSent: g.remindersSent + 1 })) };
  });
  if (!picked) return 0;
  await sendAll(
    runId,
    picked.due.map((g) => ({ kind: "reminder" as const, guest: g, mail: { to: g.email, replyTo: replyToFor(g.token), ...reminderEmail(picked.run, g, g.remindersSent) } })),
  );
  const db = await getDb();
  const byN = new Map<number, number>();
  picked.due.forEach((g) => byN.set(g.remindersSent, (byN.get(g.remindersSent) ?? 0) + 1));
  for (const [n, c] of byN) await log(db, runId, null, "reminders", `Reminder ${n} of ${MAX_REMINDERS} sent to ${c} guest(s) who haven't replied.`);
  return picked.due.length;
}

/** Closes the window: final statuses, seats, then escalations, the final headcount and guest notices. */
export async function closeRun(runId: string, opts: { force?: boolean } = {}): Promise<boolean> {
  const { now } = deps();
  const closed = await withRunLock(runId, async (tx, run) => {
    if (run.status !== "OPEN") return null;
    if (!opts.force && run.closesAt && now().getTime() < run.closesAt.getTime()) return null;
    const list = await tx.select().from(guests).where(eq(guests.runId, runId));
    const yes = list.filter((g) => g.state === "YES");
    const alloc = allocateSeats(
      yes.map((g) => ({ key: String(g.id), vip: g.vip, partySize: g.partySize, yesAt: g.yesAt ?? g.firstReplyAt ?? now(), rowOrder: g.rowOrder })),
      run.venueCapacity ?? 0,
    );
    const seated = new Set(alloc.seated);
    for (const g of list) {
      let finalStatus: Guest["finalStatus"];
      let seats = 0;
      if (g.state === "YES") {
        finalStatus = seated.has(String(g.id)) ? "ATTENDING" : "WAITLISTED";
        seats = finalStatus === "ATTENDING" ? g.partySize : 0;
      } else if (g.state === "NO" || g.state === "OPTED_OUT" || g.state === "UNCLEAR") finalStatus = "DECLINED";
      else finalStatus = "NO_REPLY";
      await tx.update(guests).set({ finalStatus, seats }).where(eq(guests.id, g.id));
    }
    await tx.update(runs).set({ status: "CLOSED", closedAt: now() }).where(eq(runs.id, runId));
    await log(tx, runId, null, "closed", `RSVP window closed. ${alloc.seatsUsed} of ${run.venueCapacity} seats filled; ${alloc.waitlisted.length} part(ies) waitlisted.`);
    return true;
  });
  if (!closed) return false;
  await sendCloseEmails(runId);
  return true;
}

async function sendCloseEmails(runId: string, opts: { finalOnly?: boolean } = {}) {
  const db = await getDb();
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  const list = await db.select().from(guests).where(eq(guests.runId, runId)).orderBy(asc(guests.rowOrder));
  const host = run.hostEmail!;
  const url = boardUrl(runId);
  const escalated = list.filter((g) => g.vip && g.finalStatus === "NO_REPLY");

  // 1. VIPs who didn't reply: straight to the host, one email each.
  if (!opts.finalOnly && escalated.length) {
    await sendAll(runId, escalated.map((g) => ({ kind: "escalation" as const, guest: g, mail: { to: host, ...escalationEmail(run, g, url) } })));
    await log(db, runId, null, "escalation", `Host alerted about ${escalated.length} VIP(s) with no reply: ${escalated.map((g) => g.guestId).join(", ")}.`);
  }

  // 2. Final headcount (with the caterer PDF when it builds).
  let pdf: Buffer | null = null;
  try {
    pdf = await cateringPdf(run, list);
  } catch (err) {
    await log(db, runId, null, "pdf_failed", `Caterer PDF couldn't be built: ${(err as Error).message}. Final email sent without it.`);
  }
  const report = buildFinalReport(run, list, { escalated: escalated.map((g) => g.guestId), boardUrl: url, pdfAttached: !!pdf });
  await db.update(runs).set({ finalReport: report }).where(eq(runs.id, runId));
  await sendAll(runId, [
    {
      kind: "final",
      mail: {
        to: host,
        subject: `${tag(run.eventId)} Final headcount`,
        text: report,
        ...(pdf ? { attachments: [{ filename: `caterer-pack-${(run.eventId ?? "event").replace(/[^A-Za-z0-9_-]/g, "")}.pdf`, content: pdf }] } : {}),
      },
    },
  ]);
  await log(db, runId, null, "final", `Final headcount sent to the host (${host}).`);
  if (opts.finalOnly) return;

  // 3. Tell guests where they stand. Declined / opted-out / bounced guests get nothing.
  const notices: Outgoing[] = [];
  for (const g of list) {
    if (g.doNotEmail) continue;
    if (g.finalStatus === "ATTENDING") notices.push({ kind: "confirm", guest: g, mail: { to: g.email, replyTo: replyToFor(g.token), ...confirmEmail(run, g) } });
    if (g.finalStatus === "WAITLISTED") notices.push({ kind: "waitlist", guest: g, mail: { to: g.email, replyTo: replyToFor(g.token), ...waitlistEmail(run, g) } });
  }
  await sendAll(runId, notices);
  const w = notices.filter((n) => n.kind === "waitlist").length;
  if (notices.length) await log(db, runId, null, "notices", `${notices.length - w} confirmation(s) and ${w} waitlist notice(s) sent to guests.`);
}

/**
 * If the final email failed (e.g. the provider was down), try again on later ticks, up to 3 attempts.
 * Only one process may retry at a time, and a run that closed moments ago with no final email recorded yet
 * is left alone: its closer is most likely still sending it (this caused a duplicate final email once).
 */
async function retryFailedFinals(runId?: string): Promise<string[]> {
  const db = await getDb();
  const now = deps().now();
  const since = new Date(now.getTime() - 24 * 3600_000);
  const closed = await db
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.status, "CLOSED"), sql`${runs.closedAt} > ${since.toISOString()}`, runId ? eq(runs.id, runId) : sql`true`));
  const retried: string[] = [];
  for (const { id } of closed) {
    const claimed = await withRunLock(id, async (tx, run) => {
      const finals = await tx.select({ status: messages.status }).from(messages).where(and(eq(messages.runId, id), eq(messages.kind, "final")));
      if (finals.some((f) => f.status !== "failed") || finals.length >= 3) return false;
      if (finals.length === 0 && (!run.closedAt || now.getTime() - run.closedAt.getTime() < 3 * 60_000)) return false;
      const marks = await tx
        .select({ kind: activity.kind, at: activity.at })
        .from(activity)
        .where(and(eq(activity.runId, id), inArray(activity.kind, ["final_retry", "final_retry_done"])))
        .orderBy(desc(activity.id))
        .limit(1);
      const inFlight = marks[0]?.kind === "final_retry" && now.getTime() - marks[0].at.getTime() < 2 * 60_000;
      if (inFlight) return false;
      await log(tx, id, null, "final_retry", "Retrying the final headcount email.");
      return true;
    });
    if (!claimed) continue;
    try {
      await sendCloseEmails(id, { finalOnly: true });
      retried.push(id);
    } finally {
      await log(db, id, null, "final_retry_done", "Final headcount retry finished.");
    }
  }
  return retried;
}

// ---------------------------------------------------------------------------
// 4. Reading state for the event page and API
// ---------------------------------------------------------------------------

export async function getRunView(runId: string) {
  const db = await getDb();
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!run) return null;
  const [guestList, msgs, acts] = await Promise.all([
    db.select().from(guests).where(eq(guests.runId, runId)).orderBy(asc(guests.rowOrder)),
    db.select().from(messages).where(eq(messages.runId, runId)).orderBy(desc(messages.id)).limit(400),
    db.select().from(activity).where(eq(activity.runId, runId)).orderBy(desc(activity.id)).limit(300),
  ]);
  return { run, guests: guestList, messages: msgs, activity: acts };
}

export async function listRecentRuns(limit = 8) {
  const db = await getDb();
  return db
    .select({ id: runs.id, eventId: runs.eventId, eventName: runs.eventName, status: runs.status, createdAt: runs.createdAt, closesAt: runs.closesAt })
    .from(runs)
    .orderBy(desc(runs.createdAt))
    .limit(limit);
}
