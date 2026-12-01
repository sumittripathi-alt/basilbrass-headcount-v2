"use client";

import { useState } from "react";

export type GuestRow = {
  id: number;
  guestId: string;
  name: string;
  email: string;
  vip: boolean;
  label: string;
  labelStyle: string;
  bucket: "coming" | "waitlisted" | "declined" | "waiting";
  seats: string;
  dietary: string;
  reminders: number;
  reply: string | null;
  readNote: string | null;
  undeliverable: string | null;
};

const FILTERS: [string, (g: GuestRow) => boolean][] = [
  ["All", () => true],
  ["Coming", (g) => g.bucket === "coming"],
  ["Waitlisted", (g) => g.bucket === "waitlisted"],
  ["Not coming", (g) => g.bucket === "declined"],
  ["Waiting", (g) => g.bucket === "waiting"],
  ["VIP", (g) => g.vip],
];

/** The guest list with quick filters and a search box. */
export default function GuestTable({ rows }: { rows: GuestRow[] }) {
  const [filter, setFilter] = useState("All");
  const [q, setQ] = useState("");
  const test = FILTERS.find(([f]) => f === filter)![1];
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((g) => test(g) && (!needle || `${g.guestId} ${g.name} ${g.email}`.toLowerCase().includes(needle)));

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="font-display text-xl text-basil">Guests</h2>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, ID or email"
          className="w-56 rounded-full border border-line bg-cream px-3 py-1.5 text-sm outline-none focus:border-brass"
        />
      </div>
      <div className="flex flex-wrap gap-2 border-b border-line bg-cream/60 px-4 py-2">
        {FILTERS.map(([f, fn]) => {
          const n = rows.filter(fn).length;
          return (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`pill border ${filter === f ? "border-basil bg-basil text-cream" : "border-line bg-white text-muted hover:border-brass"}`}
            >
              {f} <span className="opacity-70">{n}</span>
            </button>
          );
        })}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="px-3 py-2">ID</th>
              <th className="px-3 py-2">Guest</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Seats</th>
              <th className="px-3 py-2">Dietary</th>
              <th className="px-3 py-2">How we read their reply</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((g) => (
              <tr key={g.id} className="border-t border-line align-top hover:bg-cream/50">
                <td className="px-3 py-2 font-mono text-xs">{g.guestId}</td>
                <td className="px-3 py-2">
                  <div className="font-medium">
                    {g.name || "-"} {g.vip && <span className="pill ml-1 bg-brass text-white">VIP</span>}
                  </div>
                  <div className="text-xs text-muted">{g.email}</div>
                </td>
                <td className="px-3 py-2">
                  <span className={`pill ${g.labelStyle}`}>{g.label}</span>
                  {g.reminders > 0 && <div className="mt-1 text-xs text-muted">{g.reminders} reminder(s)</div>}
                </td>
                <td className="px-3 py-2 font-semibold">{g.seats}</td>
                <td className="px-3 py-2 text-xs">{g.dietary || "-"}</td>
                <td className="max-w-xs px-3 py-2 text-xs text-muted">
                  {g.reply ? (
                    <>
                      <div className="italic text-ink/80">&ldquo;{g.reply}&rdquo;</div>
                      <div className="mt-1">{g.readNote}</div>
                    </>
                  ) : (
                    (g.undeliverable ?? "-")
                  )}
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-sm text-muted">
                  No guests match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
