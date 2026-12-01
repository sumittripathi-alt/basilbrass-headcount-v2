import UploadForm from "./upload-form";
import PageHeader from "./components/page-header";
import { Icon, type IconName } from "./components/icons";

const STEPS: [string, string, IconName][] = [
  ["Upload", "One Excel file per event. Problems are listed and no guest is emailed.", "upload"],
  ["Invite", "Every guest gets one email: coming? bringing anyone? dietary needs?", "mail"],
  ["Chase", "Up to two reminders and one clarifying email for a \"maybe\". Declines and opt-outs are never emailed again.", "clock"],
  ["Seat", "VIPs first, then strictly in reply order. Whoever doesn't fit is told they're on the waitlist.", "seat"],
  ["Report", "One \"Final headcount\" email, plus a separate ESCALATION for any VIP who never replied.", "check"],
];

export default function Home() {
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="New event" sub="Upload the guest list. Get a headcount you can trust, without chasing a single guest." />
      <div className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
        <section className="rise space-y-3">
          <UploadForm />
          <p className="px-1 text-sm text-muted">
            New here?{" "}
            <a href="/BasilBrass_Input_Template.xlsx" className="font-medium text-brass hover:underline">
              Download the template
            </a>{" "}
            or try the{" "}
            <a href="/demo-EV-DEMO.xlsx" className="font-medium text-brass hover:underline">
              6-minute demo file
            </a>
            , or{" "}
            <a href="/demo" className="font-medium text-brass hover:underline">
              take the 2-minute guided demo
            </a>
            .
          </p>
        </section>

        <aside className="card rise p-6" style={{ animationDelay: "120ms" }}>
          <h2 className="text-lg font-semibold text-basil">How it works</h2>
          <ol className="mt-4 space-y-4 text-sm">
            {STEPS.map(([t, d, icon], i) => (
              <li key={t} className="rise flex gap-3" style={{ animationDelay: `${200 + i * 70}ms` }}>
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brass-soft text-brass">
                  <Icon name={icon} size={18} />
                </span>
                <span>
                  <b className="text-basil">{t}</b>
                  <span className="block text-muted">{d}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="mt-5 rounded-xl bg-lav px-4 py-3 text-xs text-muted">
            <b className="text-basil">Guests</b> sheet: guest_id, name, email, vip · <b className="text-basil">Event</b> sheet: event_id, event_name, venue_capacity,
            host_email, reminder_gap_minutes, rsvp_window_minutes
          </div>
        </aside>
      </div>
    </div>
  );
}
