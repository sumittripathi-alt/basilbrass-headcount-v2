import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getRunView } from "@/lib/engine";
import { dietarySummary, headcount } from "@/lib/report";
import type { Guest } from "@/lib/db/schema";
import LiveRefresh from "./live-refresh";
import SimulateReply from "./simulate-reply";
import GuestTable, { type GuestRow } from "./guest-table";
import CopyButton from "./copy-button";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Event | Basil & Brass Headcount" };

const fmt = (d: Date | null | undefined, withDay = false) =>
  d
    ? new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "numeric",
        minute: "2-digit",
        ...(withDay ? { day: "numeric", month: "short" } : {}),
      }).format(d)
    : "-";

const STATE_LABEL: Record<Guest["state"], [string, string]> = {
  PENDING: ["Waiting for reply", "bg-cream-deep text-muted"],
  UNCLEAR: ["Unclear, asked again", "bg-brass-soft text-brass"],
  YES: ["Coming", "bg-basil-soft text-basil"],
  NO: ["Not coming", "bg-red-50 text-red-700"],
  OPTED_OUT: ["Asked not to be contacted", "bg-red-50 text-red-700"],
  UNDELIVERABLE: ["Email can't be delivered", "bg-red-50 text-red-700"],
};
const FINAL_STYLE: Record<string, string> = {
  ATTENDING: "bg-basil text-cream",
  WAITLISTED: "bg-brass text-white",
  DECLINED: "bg-red-100 text-red-700",
  NO_REPLY: "bg-cream-deep text-muted",
};

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await getRunView(id);
  if (!view) notFound();
  const { run, guests, messages, activity } = view;
  const open = run.status === "OPEN";
  const closed = run.status === "CLOSED";

  if (run.status === "REJECTED") {
    return (
      <div className="mx-auto max-w-2xl">
        <span className="pill bg-red-100 text-red-700">REJECTED</span>
        <h1 className="mt-3 font-display text-3xl text-basil">{run.eventId ? `${run.eventId}: ` : ""}the guest list wasn&apos;t accepted</h1>
        <p className="mt-2 text-muted">No email went to any guest.{run.hostEmail ? ` The problems were emailed to ${run.hostEmail}.` : ""}</p>
        <div className="card mt-6 p-5">
          <h2 className="font-semibold text-red-700">What needs fixing</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {run.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
          {run.warnings.length > 0 && (
            <>
              <h2 className="mt-4 font-semibold text-brass">Also worth checking</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                {run.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </>
          )}
        </div>
        <a href="/" className="mt-6 inline-block rounded-full bg-basil px-5 py-2 font-semibold text-cream">
          Upload a fixed file
        </a>
      </div>
    );
  }

  const yes = guests.filter((g) => g.state === "YES");
  const wantSeats = yes.reduce((n, g) => n + g.partySize, 0);
  const total = closed ? headcount(guests) : wantSeats;
  const diet = closed ? dietarySummary(guests) : null;
  const count = (s: Guest["state"]) => guests.filter((g) => g.state === s).length;
  const outbound = messages.filter((m) => m.direction === "out");
  const simulated = outbound.some((m) => m.status === "simulated");
  const capacity = run.venueCapacity ?? 0;
  const vipSeats = closed
    ? guests.filter((g) => g.vip && g.finalStatus === "ATTENDING").reduce((n, g) => n + g.seats, 0)
    : yes.filter((g) => g.vip).reduce((n, g) => n + g.partySize, 0);
  const pct = (n: number) => `${capacity ? Math.min(100, (n / capacity) * 100) : 0}%`;
  const over = !closed && wantSeats > capacity;

  // The RSVP window as a timeline: invites, up to two reminders (only those that fit before close), close.
  const nowMs = Date.now();
  const startMs = run.startedAt?.getTime() ?? 0;
  const closeMs = run.closesAt?.getTime() ?? 0;
  const gapMs = (run.reminderGapMinutes ?? 0) * 60_000;
  const steps: { label: string; at: Date; done: boolean }[] = [{ label: "Invites sent", at: new Date(startMs), done: true }];
  for (let n = 1; n <= 2; n++) {
    const at = startMs + n * gapMs;
    if (gapMs > 0 && at < closeMs) steps.push({ label: `Reminder ${n}`, at: new Date(at), done: closed || at <= nowMs });
  }
  steps.push({ label: closed ? "Closed, headcount sent" : "Window closes", at: closed && run.closedAt ? run.closedAt : new Date(closeMs), done: closed });

  const rows: GuestRow[] = guests.map((g) => {
    const [label, style] = g.finalStatus ? [g.finalStatus, FINAL_STYLE[g.finalStatus]] : STATE_LABEL[g.state];
    const bucket: GuestRow["bucket"] = g.finalStatus
      ? g.finalStatus === "ATTENDING"
        ? "coming"
        : g.finalStatus === "WAITLISTED"
          ? "waitlisted"
          : g.finalStatus === "DECLINED"
            ? "declined"
            : "waiting"
      : g.state === "YES"
        ? "coming"
        : g.state === "PENDING" || g.state === "UNCLEAR"
          ? "waiting"
          : "declined";
    return {
      id: g.id,
      guestId: g.guestId,
      name: g.name ?? "",
      email: g.email,
      vip: g.vip,
      label,
      labelStyle: style,
      bucket,
      seats: closed ? String(g.seats) : g.state === "YES" ? String(g.partySize) : "-",
      dietary: g.dietary.map((d) => `${d.requirement}${d.count > 1 ? ` x${d.count}` : ""}`).join(", "),
      reminders: g.remindersSent,
      reply: g.lastReplyText ? g.lastReplyText.slice(0, 140) + (g.lastReplyText.length > 140 ? "..." : "") : null,
      readNote: g.lastReplyText ? `${g.readReason} (${g.readBy}, ${g.readConfidence}%)` : null,
      undeliverable: g.undeliverableReason,
    };
  });

  const stats: [string, string, string][] = [
    ["Coming", `${count("YES")}`, closed ? `${guests.filter((g) => g.finalStatus === "WAITLISTED").length} waitlisted` : "said yes"],
    ["Not coming", `${count("NO") + count("OPTED_OUT")}`, `${count("OPTED_OUT")} opted out`],
    ["Unclear", `${count("UNCLEAR")}`, "clarification sent"],
    ["No reply", `${count("PENDING")}`, `${count("UNDELIVERABLE")} undeliverable`],
    ["Emails", `${outbound.length}`, `${messages.filter((m) => m.direction === "in" && m.kind === "reply").length} replies in`],
  ];

  return (
    <div className="space-y-6">
      <LiveRefresh runId={run.id} open={open} closesAt={run.closesAt?.toISOString() ?? null} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="pill bg-brass-soft text-brass">{run.eventId}</span>
            <span className={`pill ${open ? "bg-basil-soft text-basil" : "bg-basil text-cream"}`}>{open ? "RSVPs OPEN" : "CLOSED"}</span>
          </div>
          <h1 className="mt-2 font-display text-3xl text-basil sm:text-4xl">{run.eventName || run.eventId}</h1>
          <p className="mt-1 text-sm text-muted">
            Host {run.hostEmail} · reminders every {run.reminderGapMinutes} min (max 2)
          </p>
        </div>
        {closed && (
          <div className="flex flex-wrap gap-2">
            <a href={`/api/runs/${run.id}/csv`} className="btn btn-ghost">
              Download CSV
            </a>
            <a href={`/api/runs/${run.id}/pack`} className="btn btn-primary">
              Caterer pack (PDF)
            </a>
          </div>
        )}
      </div>

      {simulated && (
        <p className="rounded-lg bg-brass-soft px-4 py-2 text-sm text-brass">
          Simulated email mode: emails below were recorded but not actually sent (no email provider configured).
        </p>
      )}
      {run.warnings.length > 0 && (
        <details className="rounded-lg bg-brass-soft/60 px-4 py-2 text-sm">
          <summary className="cursor-pointer font-semibold text-brass">{run.warnings.length} note(s) from the upload</summary>
          <ul className="mt-2 list-disc pl-5">
            {run.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}

      <section className="card p-5">
        <ol className="grid gap-4" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
          {steps.map((st) => (
            <li key={st.label} className="relative">
              <div className={`h-1.5 rounded-full ${st.done ? "bg-basil" : "bg-cream-deep"}`} />
              <p className={`mt-2 text-sm font-semibold ${st.done ? "text-basil" : "text-muted"}`}>
                {st.done ? "✓ " : ""}
                {st.label}
              </p>
              <p className="text-xs text-muted">{fmt(st.at, true)} IST</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.3fr_2fr]">
        <div className="card p-5">
          <p className="eyebrow">{closed ? "Final headcount" : "Seats requested so far"}</p>
          <p className="mt-1 font-display text-5xl text-basil">
            {total}
            <span className="ml-2 text-lg text-muted">/ {capacity} seats</span>
          </p>
          <div className="bar mt-4" title={`${vipSeats} VIP seats, ${Math.max(0, Math.min(total, capacity) - vipSeats)} other seats`}>
            <span className="bg-brass" style={{ width: pct(vipSeats) }} />
            <span className={over ? "bg-red-400" : "bg-basil"} style={{ width: pct(Math.max(0, Math.min(total, capacity) - vipSeats)) }} />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            <span>
              <span className="mr-1 inline-block h-2 w-2 rounded-full bg-brass" />
              VIP {vipSeats}
            </span>
            <span>
              <span className={`mr-1 inline-block h-2 w-2 rounded-full ${over ? "bg-red-400" : "bg-basil"}`} />
              Others {Math.max(0, total - vipSeats)}
            </span>
            <span>Free {Math.max(0, capacity - total)}</span>
          </div>
          {over && (
            <p className="mt-3 rounded-lg border border-brass bg-brass-soft px-3 py-2 text-xs">
              {wantSeats} seats requested for {capacity}. At close, VIPs are seated first, then others strictly in reply order; the rest go on the waitlist.
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {stats.map(([label, value, sub]) => (
            <div key={label} className="card p-4">
              <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
              <p className="mt-1 font-display text-3xl text-basil">{value}</p>
              <p className="text-xs text-muted">{sub}</p>
            </div>
          ))}
        </div>
      </section>

      {closed && run.finalReport && (
        <section className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <div className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl text-basil">Final headcount email</h2>
                <p className="text-xs text-muted">
                  Subject: [{run.eventId}] Final headcount · sent to {run.hostEmail}
                </p>
              </div>
              <CopyButton text={run.finalReport} label="Copy report" />
            </div>
            <pre className="mt-3 max-h-96 overflow-auto rounded-lg bg-cream p-3 text-xs leading-relaxed" data-testid="final-report">
              {run.finalReport}
            </pre>
          </div>
          {diet && (
            <div className="card p-5">
              <h2 className="font-display text-xl text-basil">Dietary summary</h2>
              <p className="text-xs text-muted">Attending guests and their plus-ones</p>
              <ul className="mt-4 space-y-3 text-sm">
                {[...diet.counts, { requirement: "No requirement", count: diet.noRequirement }].map((d) => (
                  <li key={d.requirement}>
                    <div className="flex justify-between">
                      <span>{d.requirement}</span>
                      <b>{d.count}</b>
                    </div>
                    <div className="bar mt-1 h-2">
                      <span className="bg-basil" style={{ width: `${total ? (d.count / total) * 100 : 0}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <GuestTable rows={rows} />

      <div className={`grid gap-6 ${open && process.env.DEMO_TOOLS !== "false" ? "lg:grid-cols-2" : ""}`}>
        {open && process.env.DEMO_TOOLS !== "false" && <SimulateReply runId={run.id} guests={guests.map((g) => ({ guestId: g.guestId, name: g.name ?? "" }))} />}

        <section className="card p-4">
          <h2 className="font-display text-xl text-basil">Activity</h2>
          <ol className="mt-3 max-h-[28rem] space-y-2 overflow-auto text-sm">
            {activity.map((a) => (
              <li key={a.id} className="flex gap-3">
                <span className="w-14 shrink-0 font-mono text-xs text-muted">{fmt(a.at)}</span>
                <span>{a.message}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <section className="card p-4">
        <h2 className="font-display text-xl text-basil">Every email</h2>
        <ul className="mt-3 divide-y divide-line text-sm">
          {messages.map((m) => (
            <li key={m.id} className="py-2">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                  <span className="w-14 font-mono text-xs text-muted">{fmt(m.createdAt)}</span>
                  <span className={`pill ${m.direction === "in" ? "bg-basil-soft text-basil" : "bg-cream-deep text-ink"}`}>
                    {m.direction === "in" ? "IN" : "OUT"} · {m.kind}
                  </span>
                  <span className="font-medium">{m.subject}</span>
                  <span className="text-xs text-muted">
                    {m.direction === "in" ? `from ${m.fromAddr ?? m.toAddr}` : `to ${m.toAddr}`} · {m.status}
                    {m.error ? ` (${m.error})` : ""}
                  </span>
                </summary>
                <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-cream p-3 font-sans text-xs">{m.body}</pre>
              </details>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
