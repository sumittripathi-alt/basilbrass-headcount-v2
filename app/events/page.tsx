import { listRecentRuns } from "@/lib/engine";
import PageHeader from "../components/page-header";
import { Icon } from "../components/icons";

export const dynamic = "force-dynamic";

const fmt = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(d) : "-";

const STATUS: Record<string, [string, string]> = {
  OPEN: ["RSVPs open", "bg-brass-soft text-brass"],
  CLOSED: ["Headcount sent", "bg-basil text-white"],
  REJECTED: ["File rejected", "bg-red-50 text-red-600"],
};

export default async function EventsPage() {
  let runs: Awaited<ReturnType<typeof listRecentRuns>> = [];
  let failed = false;
  try {
    runs = await listRecentRuns(30);
  } catch {
    failed = true;
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader crumbs={[["New event", "/"]]} title="Events" sub="Every uploaded guest list, newest first." />
      {failed ? (
        <p className="card p-6 text-sm text-red-600">Couldn&apos;t load events right now. Check System status and try again.</p>
      ) : runs.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="text-basil">No events yet.</p>
          <a href="/" className="btn btn-accent mt-4">
            <Icon name="upload" size={16} /> Upload a guest list
          </a>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {runs.map((r, i) => {
            const [label, style] = STATUS[r.status] ?? [r.status, "bg-cream-deep text-muted"];
            return (
              <li key={r.id} className="rise" style={{ animationDelay: `${Math.min(i, 10) * 50}ms` }}>
                <a href={`/events/${r.id}`} className="card lift block p-5 hover:border-brass">
                  <div className="flex items-center justify-between gap-2">
                    <span className="chip">{r.eventId ?? "No ID"}</span>
                    <span className={`pill ${style}`}>
                      {r.status === "OPEN" && <span className="live-dot" />}
                      {label}
                    </span>
                  </div>
                  <p className="mt-3 truncate text-lg font-semibold text-basil">{r.eventName || r.eventId || "Rejected upload"}</p>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                    <Icon name="calendar" size={14} /> Uploaded {fmt(r.createdAt)} IST{r.status === "OPEN" ? ` · closes ${fmt(r.closesAt)}` : ""}
                  </p>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
