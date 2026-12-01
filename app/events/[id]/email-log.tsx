"use client";

import { useState } from "react";

export type MailRow = { id: number; at: string; direction: string; kind: string; subject: string; who: string; status: string; error: string | null; body: string };

/** Every email in and out, inbox style: list on the left, the selected message on the right. */
export default function EmailLog({ rows }: { rows: MailRow[] }) {
  const [sel, setSel] = useState(rows[0]?.id ?? null);
  const [dir, setDir] = useState<"all" | "in" | "out">("all");
  const shown = rows.filter((m) => dir === "all" || m.direction === dir);
  const cur = rows.find((m) => m.id === sel) ?? shown[0];

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 className="text-lg font-semibold text-basil">Every email</h2>
        <div className="flex gap-1 rounded-full bg-lav p-1 text-xs">
          {(["all", "out", "in"] as const).map((d) => (
            <button key={d} type="button" onClick={() => setDir(d)} className={`rounded-full px-3 py-1 ${dir === d ? "bg-brass text-white" : "text-basil"}`}>
              {d === "all" ? `All ${rows.length}` : d === "out" ? "Sent" : "Received"}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="p-6 text-sm text-muted">No emails yet.</p>
      ) : (
        <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <ul className="max-h-[30rem] overflow-auto border-r border-line">
            {shown.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => setSel(m.id)}
                  className={`block w-full border-b border-line px-5 py-3 text-left text-sm ${cur?.id === m.id ? "bg-lav" : "hover:bg-cream"}`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-muted">
                    <span className={`pill ${m.direction === "in" ? "bg-brass-soft text-brass" : "bg-basil-soft text-basil"}`}>
                      {m.direction === "in" ? "IN" : "OUT"} · {m.kind}
                    </span>
                    <span>{m.at}</span>
                  </div>
                  <p className="mt-1 truncate font-medium text-basil">{m.subject}</p>
                  <p className="truncate text-xs text-muted">
                    {m.who} · {m.status}
                    {m.error ? ` (${m.error})` : ""}
                  </p>
                </button>
              </li>
            ))}
          </ul>
          {cur && (
            <article className="max-h-[30rem] overflow-auto px-6 py-5">
              <h3 className="font-semibold text-basil">{cur.subject}</h3>
              <p className="mt-1 text-xs text-muted">
                {cur.direction === "in" ? "From" : "To"} {cur.who} · {cur.at} IST · {cur.status}
              </p>
              <pre className="mt-4 whitespace-pre-wrap font-sans text-sm leading-relaxed text-ink">{cur.body}</pre>
            </article>
          )}
        </div>
      )}
    </section>
  );
}
