import { listRecentRuns } from "@/lib/engine";
import UploadForm from "./upload-form";

export const dynamic = "force-dynamic";

const STEPS: [string, string][] = [
  ["Upload", "One Excel file per event. If anything is wrong you're told exactly what, and no guest is emailed."],
  ["Invite", "Every guest gets one email: coming? bringing anyone? any dietary needs?"],
  ["Chase", "Up to two reminders, one clarifying email for a \"maybe\". Declines and opt-outs are never emailed again."],
  ["Seat", "VIPs first, then strictly in reply order. Whoever doesn't fit is told they're on the waitlist."],
  ["Report", "One \"Final headcount\" email, plus a separate ESCALATION for any VIP who never replied."],
];

const fmt = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(d) : "-";

const STATUS_STYLE: Record<string, string> = {
  OPEN: "bg-basil-soft text-basil",
  CLOSED: "bg-basil text-cream",
  REJECTED: "bg-red-100 text-red-700",
};

export default async function Home() {
  const recent = await listRecentRuns(6).catch(() => []);

  return (
    <div className="space-y-12">
      <section className="grid items-start gap-10 lg:grid-cols-[1.15fr_1fr]">
        <div>
          <p className="eyebrow">For event hosts</p>
          <h1 className="mt-3 font-display text-4xl leading-[1.1] text-basil sm:text-5xl">
            Upload the guest list.
            <br />
            <span className="text-brass">Get a headcount you can trust.</span>
          </h1>
          <p className="mt-4 max-w-xl text-muted">
            We email every guest, chase the ones who don&apos;t reply, read answers like &ldquo;will bring my wife, she&apos;s Jain&rdquo;, keep to the venue&apos;s
            capacity, and send you one final headcount with a dietary summary when RSVPs close.
          </p>
          <div className="mt-8">
            <UploadForm />
          </div>
          <p className="mt-3 text-sm text-muted">
            New here?{" "}
            <a href="/BasilBrass_Input_Template.xlsx" className="font-semibold text-basil underline decoration-brass underline-offset-4">
              Download the template
            </a>{" "}
            or try the{" "}
            <a href="/demo-EV-DEMO.xlsx" className="font-semibold text-basil underline decoration-brass underline-offset-4">
              6-minute demo file
            </a>
            .
          </p>
        </div>

        <aside className="card overflow-hidden">
          <div className="bg-basil px-5 py-4 text-cream">
            <p className="text-xs font-semibold uppercase tracking-widest text-brass-soft">How it works</p>
            <p className="mt-1 font-display text-xl">Nobody on the team chases a single guest.</p>
          </div>
          <ol className="relative space-y-5 p-5 text-sm">
            <span className="absolute bottom-8 left-[31px] top-8 w-px bg-line" aria-hidden />
            {STEPS.map(([t, d], i) => (
              <li key={t} className="relative flex gap-4">
                <span className="z-[1] grid h-6 w-6 shrink-0 place-items-center rounded-full border border-brass bg-white text-xs font-bold text-brass">{i + 1}</span>
                <span>
                  <b className="text-ink">{t}</b>
                  <span className="block text-muted">{d}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="border-t border-line bg-cream px-5 py-4 text-xs text-muted">
            <b className="text-ink">Guests</b> sheet: guest_id, name, email, vip · <b className="text-ink">Event</b> sheet: event_id, event_name, venue_capacity, host_email,
            reminder_gap_minutes, rsvp_window_minutes
          </div>
        </aside>
      </section>

      <section id="recent" className="scroll-mt-20">
        <div className="flex items-end justify-between">
          <h2 className="font-display text-2xl text-basil">Recent events</h2>
          <span className="text-xs text-muted">Latest uploads, newest first</span>
        </div>
        {recent.length === 0 ? (
          <p className="card mt-3 p-5 text-sm text-muted">No events yet. Upload a guest list to start one.</p>
        ) : (
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recent.map((r) => (
              <li key={r.id}>
                <a href={`/events/${r.id}`} className="card block p-4 transition hover:border-brass">
                  <div className="flex items-center justify-between gap-2">
                    <span className="pill bg-brass-soft text-brass">{r.eventId ?? "No ID"}</span>
                    <span className={`pill ${STATUS_STYLE[r.status] ?? "bg-cream-deep text-muted"}`}>{r.status}</span>
                  </div>
                  <p className="mt-2 truncate font-medium">{r.eventName || r.eventId || "Rejected upload"}</p>
                  <p className="text-xs text-muted">
                    Uploaded {fmt(r.createdAt)} IST{r.status === "OPEN" ? ` · closes ${fmt(r.closesAt)}` : ""}
                  </p>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card p-5 text-sm text-muted">
        <h2 className="font-display text-lg text-basil">For scripts</h2>
        <p className="mt-1">
          <code className="rounded bg-cream-deep px-1">POST /api/upload</code> with the .xlsx as multipart field <code className="rounded bg-cream-deep px-1">file</code> or as
          the raw body. Returns JSON: <code>200</code> started, <code>422</code> rejected with <code>errors[]</code>. Add <code>?dryRun=1</code> to check only.
        </p>
      </section>
    </div>
  );
}
