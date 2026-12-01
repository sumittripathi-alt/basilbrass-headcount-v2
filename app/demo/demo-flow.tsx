"use client";

import { useState } from "react";
import { Icon } from "../components/icons";

type DemoGuest = { guestId: string; name: string; vip: boolean; reply: string | null; note: string };
type Reading = { intent: string; plusOnes: number; dietary: { requirement: string; count: number }[]; confidence: number; readBy: string; reason: string };
type Sent = { outcome: string; reading?: Reading; error?: string };

const INTENT: Record<string, [string, string]> = {
  yes: ["Coming", "bg-brass text-white"],
  no: ["Not coming", "bg-basil text-white"],
  unclear: ["Unclear", "bg-brass-soft text-brass"],
  opt_out: ["Opted out", "bg-red-100 text-red-700"],
};

function Step({ n, title, done, active, children }: { n: number; title: string; done: boolean; active: boolean; children: React.ReactNode }) {
  return (
    <section className={`card rise p-6 transition ${active ? "border-brass shadow-[0_10px_30px_-18px_rgba(217,87,222,0.6)]" : done ? "" : "opacity-60"}`} style={{ animationDelay: `${n * 80}ms` }}>
      <div className="flex items-center gap-3">
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold ${done ? "bg-brass text-white" : active ? "bg-brass-soft text-brass" : "bg-cream-deep text-muted"}`}>
          {done ? "✓" : n}
        </span>
        <h2 className="text-lg font-semibold text-basil">{title}</h2>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

const status = (report: string, id: string) => (report.match(new RegExp(`^${id} \\| (\\w+)`, "m"))?.[1] ?? "unknown").toLowerCase().replace("_", " ");

function ReadingChip({ r }: { r: Reading }) {
  const [label, style] = INTENT[r.intent] ?? [r.intent, "bg-cream-deep text-muted"];
  return (
    <div className="pop mt-2 flex flex-wrap items-center gap-2 text-xs">
      <span className={`pill ${style}`}>{label}</span>
      {r.intent === "yes" && <span className="chip">party of {r.plusOnes + 1}</span>}
      {r.dietary.map((d) => (
        <span key={d.requirement} className={`chip ${/allerg/i.test(d.requirement) ? "!bg-red-50 !text-red-600" : ""}`}>
          {d.requirement} ×{d.count}
        </span>
      ))}
      <span className="text-muted">
        read by {r.readBy === "gemini" ? "AI" : "keyword rules"} · {r.confidence}%
      </span>
    </div>
  );
}

export default function DemoFlow({ guests, followUp, capacity }: { guests: DemoGuest[]; followUp: { guestId: string; reply: string }; capacity: number }) {
  const [host, setHost] = useState("");
  const [run, setRun] = useState<{ runId: string; closesAt?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<Record<string, Sent>>({});
  const [report, setReport] = useState<string | null>(null);

  const replying = guests.filter((g) => g.reply);
  const allSent = replying.every((g) => sent[g.guestId]) && !!sent["follow-up"];
  const followUpReady = !!sent[followUp.guestId];

  async function start() {
    setBusy("start");
    setErr(null);
    try {
      const r = await fetch("/api/demo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hostEmail: host }) });
      const j = await r.json();
      if (!r.ok || !j.runId) throw new Error(j.error ?? j.message ?? `The server answered ${r.status}.`);
      setRun({ runId: j.runId, closesAt: j.closesAt });
      setSent({});
      setReport(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function reply(key: string, guestId: string, text: string) {
    if (!run) return;
    setBusy(key);
    try {
      const r = await fetch(`/api/runs/${run.runId}/simulate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ guestId, text }) });
      const j = (await r.json()) as Sent;
      setSent((s) => ({ ...s, [key]: r.ok ? j : { outcome: "", error: j.error ?? `Error ${r.status}` } }));
    } catch (e) {
      setSent((s) => ({ ...s, [key]: { outcome: "", error: (e as Error).message } }));
    } finally {
      setBusy(null);
    }
  }

  async function sendAll() {
    for (const g of replying) if (!sent[g.guestId]) await reply(g.guestId, g.guestId, g.reply!);
    if (!sent["follow-up"]) await reply("follow-up", followUp.guestId, followUp.reply);
  }

  async function close() {
    if (!run) return;
    setBusy("close");
    setErr(null);
    try {
      const r = await fetch("/api/demo/close", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ runId: run.runId }) });
      const j = await r.json();
      if (!r.ok || !j.finalReport) throw new Error(j.error ?? "The window didn't close. Try again.");
      setReport(j.finalReport);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const followGuest = guests.find((g) => g.guestId === followUp.guestId);

  return (
    <div className="space-y-5">
      {err && <p className="pop rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err}</p>}

      <Step n={1} title="Start a sample event" done={!!run} active={!run}>
        <p className="text-sm text-muted">
          8 guests (2 VIPs) for {capacity} seats, a 5-minute RSVP window and reminders every 2 minutes, just like an uploaded Excel file.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="Your email (optional: receive the real final headcount)"
            className="min-w-[18rem] flex-1 rounded-full border border-line bg-lav px-4 py-2 text-sm outline-none focus:border-brass"
          />
          <button type="button" onClick={start} disabled={busy !== null} className="btn btn-accent disabled:opacity-60" data-testid="demo-start">
            <Icon name="play" size={16} /> {busy === "start" ? "Starting..." : run ? "Start again" : "Start demo event"}
          </button>
        </div>
        {run && (
          <p className="pop mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="live-dot" /> <span className="text-basil">EV-DEMO is live: invitations recorded for all 8 guests.</span>
            <a href={`/events/${run.runId}`} target="_blank" rel="noreferrer" className="font-medium text-brass hover:underline">
              Open the live event page ↗
            </a>
          </p>
        )}
      </Step>

      <Step n={2} title="Guests reply in their own words" done={allSent} active={!!run && !allSent}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">Each reply goes through the same reader and rules as a real email. Order matters: seats go to VIPs first, then in reply order.</p>
          <button type="button" onClick={sendAll} disabled={!run || busy !== null || allSent} className="btn btn-primary disabled:opacity-50">
            Send all replies
          </button>
        </div>
        <ul className="mt-4 space-y-3">
          {guests.map((g, i) => {
            const s = sent[g.guestId];
            return (
              <li key={g.guestId} className="rise rounded-2xl bg-cream px-4 py-3" style={{ animationDelay: `${i * 50}ms` }}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-basil">
                      <span className="mr-2 font-mono text-xs text-muted">{g.guestId}</span>
                      {g.name} {g.vip && <span className="pill ml-1 bg-brass text-white">VIP</span>}
                      <span className="ml-2 text-xs font-normal text-muted">{g.note}</span>
                    </p>
                    {g.reply ? (
                      <p className="mt-1 inline-block rounded-2xl rounded-tl-sm bg-white px-3 py-1.5 text-sm text-ink shadow-sm">&ldquo;{g.reply}&rdquo;</p>
                    ) : (
                      <p className="mt-1 text-sm italic text-muted">No reply. At close, the host gets a separate ESCALATION email.</p>
                    )}
                    {s?.reading && <ReadingChip r={s.reading} />}
                    {s?.error && <p className="mt-1 text-xs text-red-600">{s.error}</p>}
                  </div>
                  {g.reply && (
                    <button
                      type="button"
                      onClick={() => reply(g.guestId, g.guestId, g.reply!)}
                      disabled={!run || busy !== null || !!s}
                      className="btn btn-ghost shrink-0 disabled:opacity-50"
                    >
                      {busy === g.guestId ? "Reading..." : s ? "Sent" : "Send"}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
          {followUpReady && followGuest && (
            <li className="pop rounded-2xl border border-dashed border-brass/50 bg-brass-soft/40 px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-basil">
                    <span className="mr-2 font-mono text-xs text-muted">{followGuest.guestId}</span>
                    {followGuest.name} answers the clarifying email
                  </p>
                  <p className="mt-1 inline-block rounded-2xl rounded-tl-sm bg-white px-3 py-1.5 text-sm text-ink shadow-sm">&ldquo;{followUp.reply}&rdquo;</p>
                  {sent["follow-up"]?.reading && <ReadingChip r={sent["follow-up"].reading} />}
                </div>
                <button
                  type="button"
                  onClick={() => reply("follow-up", followUp.guestId, followUp.reply)}
                  disabled={busy !== null || !!sent["follow-up"]}
                  className="btn btn-ghost shrink-0 disabled:opacity-50"
                >
                  {busy === "follow-up" ? "Reading..." : sent["follow-up"] ? "Sent" : "Send"}
                </button>
              </div>
            </li>
          )}
        </ul>
      </Step>

      <Step n={3} title="Close the RSVP window" done={!!report} active={!!run && allSent && !report}>
        <p className="text-sm text-muted">
          Real events close on their own at the time in the Excel file. For the demo you can close now: seats are given out and every email goes at once.
        </p>
        <button type="button" onClick={close} disabled={!run || busy !== null || !!report} className="btn btn-accent mt-4 disabled:opacity-50" data-testid="demo-close">
          <Icon name="clock" size={16} /> {busy === "close" ? "Closing..." : "Close the window now"}
        </button>
        {busy === "close" && <div className="shimmer mt-4 h-24 rounded-xl" />}
      </Step>

      <Step n={4} title="The host's Final headcount" done={!!report} active={!!report}>
        {report ? (
          <div className="pop space-y-4">
            <pre className="max-h-80 overflow-auto rounded-xl bg-lav p-4 text-xs leading-relaxed text-ink">{report}</pre>
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              {[
                "Neha (VIP) is seated first, even though others replied too.",
                `After VIPs, seats follow reply order: Kavya's party of 3 is ${status(report, "G007")}, Farhan is ${status(report, "G008")}.`,
                "Ananya got exactly one clarifying email, then declined.",
                "\"40 friends\" was never confirmed, so no seats were held.",
                "Arjun opted out and was never emailed again.",
                "Vikram (VIP) never replied: separate ESCALATION email to the host.",
              ].map((t, i) => (
                <p key={t} className="rise flex gap-2 rounded-xl bg-cream px-3 py-2 text-basil" style={{ animationDelay: `${i * 70}ms` }}>
                  <span className="text-brass">✓</span> {t}
                </p>
              ))}
            </div>
            {run && (
              <div className="flex flex-wrap gap-2">
                <a href={`/events/${run.runId}`} className="btn btn-primary">
                  Open the event page
                </a>
                <a href={`/api/runs/${run.runId}/pack`} className="btn btn-ghost">
                  Caterer pack (PDF)
                </a>
                <a href={`/api/runs/${run.runId}/csv`} className="btn btn-ghost">
                  Download CSV
                </a>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">Appears here when the window closes.</p>
        )}
      </Step>
    </div>
  );
}
