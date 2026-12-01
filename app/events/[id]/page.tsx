import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getRunView } from "@/lib/engine";
import { dietarySummary, headcount } from "@/lib/report";
import type { Guest } from "@/lib/db/schema";
import LiveRefresh from "./live-refresh";
import SimulateReply from "./simulate-reply";
import GuestTable, { type GuestRow } from "./guest-table";
import CopyButton from "./copy-button";
import Donut, { type Slice } from "./donut";
import EmailLog, { type MailRow } from "./email-log";
import PageHeader from "../../components/page-header";
import { Icon, type IconName } from "../../components/icons";
import CountUp from "../../components/count-up";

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
  YES: ["Coming", "bg-brass-soft text-brass"],
  NO: ["Not coming", "bg-red-50 text-red-700"],
  OPTED_OUT: ["Asked not to be contacted", "bg-red-50 text-red-700"],
  UNDELIVERABLE: ["Email can't be delivered", "bg-red-50 text-red-700"],
};
const FINAL_STYLE: Record<string, string> = {
  ATTENDING: "bg-brass text-white",
  WAITLISTED: "bg-brass-soft text-brass",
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
        <a href="/" className="btn btn-accent mt-6">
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
  const fin = (s: string) => guests.filter((g) => g.finalStatus === s).length;
  const outbound = messages.filter((m) => m.direction === "out");
  const simulated = outbound.some((m) => m.status === "simulated");
  const capacity = run.venueCapacity ?? 0;
  const over = !closed && wantSeats > capacity;
  const pendingVips = guests.filter((g) => g.vip && (g.state === "PENDING" || g.state === "UNCLEAR"));
  const read = guests.filter((g) => g.lastReplyText);
  const byAi = read.filter((g) => g.readBy === "gemini").length;
  const lowConf = read.filter((g) => (g.readConfidence ?? 100) < 70).length;

  // The RSVP window as a timeline: invites, up to two reminders (only those that fit before close), close.
  const nowMs = Date.now();
  const startMs = run.startedAt?.getTime() ?? 0;
  // A window closed early (guided demo) ends at closedAt: reminders after that never happened.
  const closeMs = closed && run.closedAt ? Math.min(run.closedAt.getTime(), run.closesAt?.getTime() ?? Infinity) : (run.closesAt?.getTime() ?? 0);
  const gapMs = (run.reminderGapMinutes ?? 0) * 60_000;
  const steps: { label: string; at: Date; done: boolean }[] = [{ label: "Invites sent", at: new Date(startMs), done: true }];
  for (let n = 1; n <= 2; n++) {
    const at = startMs + n * gapMs;
    if (gapMs > 0 && at < closeMs) steps.push({ label: `Reminder ${n}`, at: new Date(at), done: closed || at <= nowMs });
  }
  steps.push({ label: closed ? "Headcount sent" : "Window closes", at: closed && run.closedAt ? run.closedAt : new Date(run.closesAt?.getTime() ?? 0), done: closed });

  const slices: Slice[] = closed
    ? [
        { label: "Attending", value: fin("ATTENDING"), color: "var(--color-brass)" },
        { label: "Waitlisted", value: fin("WAITLISTED"), color: "#f2b8f4" },
        { label: "Declined", value: fin("DECLINED"), color: "var(--color-basil)" },
        { label: "No reply", value: fin("NO_REPLY"), color: "#d7d6e6" },
      ]
    : [
        { label: "Coming", value: count("YES"), color: "var(--color-brass)" },
        { label: "Unclear", value: count("UNCLEAR"), color: "#f2b8f4" },
        { label: "Not coming", value: count("NO") + count("OPTED_OUT"), color: "var(--color-basil)" },
        { label: "Waiting", value: count("PENDING") + count("UNDELIVERABLE"), color: "#d7d6e6" },
      ];
  const pct = (n: number) => (guests.length ? Math.round((n / guests.length) * 100) : 0);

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
      readNote: g.lastReplyText ? `${g.readReason} (${g.readBy === "gemini" ? "AI" : "keyword rules"}, ${g.readConfidence}%)` : null,
      undeliverable: g.undeliverableReason,
    };
  });

  const mail: MailRow[] = messages.map((m) => ({
    id: m.id,
    at: fmt(m.createdAt, true),
    direction: m.direction,
    kind: m.kind,
    subject: m.subject ?? "(no subject)",
    who: (m.direction === "in" ? m.fromAddr : m.toAddr) ?? "-",
    status: m.status,
    error: m.error,
    body: m.body ?? "",
  }));

  const kpis: [string, string, string, IconName][] = [
    ["Guests", `${guests.length}`, `${guests.filter((g) => g.vip).length} VIP`, "users"],
    [closed ? "Final headcount" : "Seats requested", `${total}`, `of ${capacity} seats${over ? " · over capacity" : ""}`, "seat"],
    [closed ? "Waitlisted" : "Coming", `${closed ? fin("WAITLISTED") : count("YES")}`, closed ? "told they're on the waitlist" : "said yes so far", "check"],
    [open ? "VIPs still pending" : "Emails sent", open ? `${pendingVips.length}` : `${outbound.length}`, open ? (pendingVips.map((g) => g.guestId).join(", ") || "all VIPs answered") : `${messages.filter((m) => m.direction === "in" && m.kind === "reply").length} replies in`, open ? "star" : "mail"],
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        crumbs={[["Events", "/events"]]}
        title={run.eventName || run.eventId || "Event"}
        sub={
          <span className="flex flex-wrap items-center gap-2">
            <span className="chip">{run.eventId}</span>
            <span className={`pill ${open ? "bg-brass-soft text-brass" : "bg-basil text-white"}`}>
              {open && <span className="live-dot" />}
              {open ? "RSVPs open" : "Closed"}
            </span>
            <span>Host {run.hostEmail} · reminders every {run.reminderGapMinutes} min (max 2)</span>
          </span>
        }
        right={
          closed ? (
            <div className="flex flex-wrap gap-2">
              <a href={`/api/runs/${run.id}/csv`} className="btn btn-ghost">
                Download CSV
              </a>
              <a href={`/api/runs/${run.id}/pack`} className="btn btn-accent">
                Caterer pack (PDF)
              </a>
            </div>
          ) : undefined
        }
      />

      <LiveRefresh runId={run.id} open={open} closesAt={run.closesAt?.toISOString() ?? null} />

      {simulated && (
        <p className="rounded-xl bg-brass-soft px-4 py-2 text-sm text-brass">Simulated email mode: emails below were recorded but not actually sent (no email provider configured).</p>
      )}
      {run.warnings.length > 0 && (
        <details className="rounded-xl bg-lav px-4 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-basil">{run.warnings.length} note(s) from the upload</summary>
          <ul className="mt-2 list-disc pl-5 text-muted">
            {run.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(([label, value, sub, icon], i) => (
          <div key={label} className="card rise lift flex items-center gap-4 p-5" style={{ animationDelay: `${i * 70}ms` }}>
            <span className="icon-dot">
              <Icon name={icon} />
            </span>
            <div className="min-w-0">
              <p className="text-sm text-muted">{label}</p>
              <p className="text-2xl font-semibold text-basil">
                <CountUp value={value} />
              </p>
              <p className="truncate text-xs text-muted">{sub}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-[1fr_1.6fr]">
        <div className="card rise p-5" style={{ animationDelay: "200ms" }}>
          <h2 className="text-lg font-semibold text-basil">{closed ? "Final status" : "Replies so far"}</h2>
          <Donut slices={slices} center={`${guests.length}`} sub="Guests" />
          <ul className="mt-2 space-y-2">
            {slices.map((s) => (
              <li key={s.label} className="flex items-center justify-between rounded-xl bg-cream px-3 py-2 text-sm">
                <span className="flex items-center gap-2">
                  <span className="h-6 w-1.5 rounded-full" style={{ background: s.color }} />
                  <span className="text-muted">{s.label}</span>
                  <b className="text-basil">{s.value}</b>
                </span>
                <span className="rounded-lg bg-cream-deep px-2 py-0.5 text-xs font-semibold text-basil">{pct(s.value)}%</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-4">
          <div className="card rise p-5" style={{ animationDelay: "260ms" }}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-basil">Seats</h2>
              <span className="chip">{capacity} capacity</span>
            </div>
            <div className="bar mt-4 h-3" title={`${Math.min(total, capacity)} of ${capacity} seats`}>
              <span className={`grow ${over ? "bg-red-400" : "bg-brass"}`} style={{ width: `${capacity ? Math.min(100, (total / capacity) * 100) : 0}%` }} />
            </div>
            <p className="mt-2 text-sm text-muted">
              {total} {closed ? "seated" : "requested"} · {Math.max(0, capacity - total)} free
              {over && <span className="text-red-600"> · {wantSeats - capacity} over: at close VIPs are seated first, then strictly in reply order</span>}
            </p>
            <ol className="mt-5 grid gap-3" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
              {steps.map((st) => (
                <li key={st.label}>
                  <div className={`h-1.5 rounded-full ${st.done ? "grow bg-brass" : "bg-cream-deep"}`} />
                  <p className={`mt-2 text-xs font-semibold ${st.done ? "text-brass" : "text-muted"}`}>
                    {st.done ? "✓ " : ""}
                    {st.label}
                  </p>
                  <p className="text-xs text-muted">{fmt(st.at)} IST</p>
                </li>
              ))}
            </ol>
          </div>

          <div className="card rise p-5" style={{ animationDelay: "320ms" }}>
            <h2 className="text-lg font-semibold text-basil">Dietary needs</h2>
            {(() => {
              const items = diet
                ? [...diet.counts, { requirement: "No requirement", count: diet.noRequirement }]
                : Object.entries(
                    yes.reduce<Record<string, number>>((m, g) => {
                      for (const d of g.dietary) m[d.requirement] = (m[d.requirement] ?? 0) + d.count;
                      return m;
                    }, {}),
                  ).map(([requirement, count]) => ({ requirement, count }));
              const max = Math.max(1, total);
              if (!items.length) return <p className="mt-3 text-sm text-muted">None mentioned yet.</p>;
              return (
                <ul className="mt-4 space-y-3 text-sm">
                  {items.map((d, i) => (
                    <li key={d.requirement} className="grid grid-cols-[8rem_1fr_2rem] items-center gap-3">
                      <span className={`truncate ${/allerg/i.test(d.requirement) ? "font-semibold text-red-600" : "text-basil"}`}>{d.requirement}</span>
                      <span className="bar h-6 rounded-lg">
                        <span className={`grow rounded-lg ${/allerg/i.test(d.requirement) ? "bg-red-400" : i % 2 === 0 ? "bg-brass" : "bg-basil"}`} style={{ width: `${(d.count / max) * 100}%` }} />
                      </span>
                      <b className="text-right text-basil">{d.count}</b>
                    </li>
                  ))}
                </ul>
              );
            })()}
            {read.length > 0 && (
              <p className="mt-4 border-t border-line pt-3 text-xs text-muted">
                Replies read: {byAi} by AI, {read.length - byAi} by keyword rules{lowConf ? ` · ${lowConf} low-confidence (check below)` : ""}
              </p>
            )}
          </div>
        </div>
      </section>

      {closed && run.finalReport && (
        <section className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-basil">Final headcount email</h2>
              <p className="text-xs text-muted">
                Subject: [{run.eventId}] Final headcount · sent to {run.hostEmail}
              </p>
            </div>
            <CopyButton text={run.finalReport} label="Copy report" />
          </div>
          <pre className="mt-3 max-h-96 overflow-auto rounded-xl bg-lav p-4 text-xs leading-relaxed text-ink" data-testid="final-report">
            {run.finalReport}
          </pre>
        </section>
      )}

      <GuestTable rows={rows} />

      <div className={`grid gap-6 ${open && process.env.DEMO_TOOLS !== "false" ? "lg:grid-cols-2" : ""}`}>
        {open && process.env.DEMO_TOOLS !== "false" && <SimulateReply runId={run.id} guests={guests.map((g) => ({ guestId: g.guestId, name: g.name ?? "" }))} />}
        <section className="card p-5">
          <h2 className="text-lg font-semibold text-basil">Activity</h2>
          <ol className="mt-3 max-h-[28rem] space-y-2 overflow-auto text-sm">
            {activity.map((a) => (
              <li key={a.id} className="flex gap-3">
                <span className="w-16 shrink-0 text-xs text-muted">{fmt(a.at)}</span>
                <span className="text-ink">{a.message}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <EmailLog rows={mail} />
    </div>
  );
}
