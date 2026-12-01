"use client";

import { useRef, useState } from "react";

type Result = {
  ok: boolean;
  status: string;
  message: string;
  runId?: string;
  eventId?: string;
  eventName?: string;
  errors: string[];
  warnings: string[];
  guestCount?: number;
  invitesSent?: number;
  closesAt?: string;
  reminderTimes?: string[];
  boardPath?: string;
  emailMode?: string;
  hostNotified?: boolean;
  preview?: { subject: string; text: string };
};

const ist = (iso?: string) =>
  iso ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", day: "numeric", month: "short" }).format(new Date(iso)) + " IST" : "";

export default function UploadForm() {
  const [file, setFile] = useState<File | null>(null);
  const [dryRun, setDryRun] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setResult({ ok: false, status: "NO_FILE", message: "Choose the guest list file first.", errors: ["No file chosen."], warnings: [] });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/upload${dryRun ? "?dryRun=1" : ""}`, { method: "POST", body: fd });
      const data = (await res.json().catch(() => null)) as Result | null;
      setResult(data ?? { ok: false, status: "ERROR", message: `The server answered ${res.status}.`, errors: [], warnings: [] });
    } catch (err) {
      setResult({ ok: false, status: "ERROR", message: "Couldn't reach the server. Check your connection and try again.", errors: [(err as Error).message], warnings: [] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <form onSubmit={submit} action="/api/upload" method="post" encType="multipart/form-data" className="card p-5" data-testid="upload-form">
        <label
          htmlFor="file"
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files?.[0];
            if (f) setFile(f);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-10 text-center transition ${
            drag ? "border-basil bg-basil-soft" : "border-line bg-cream hover:border-brass"
          }`}
        >
          <span className="font-display text-xl text-basil">{file ? file.name : "Drop the guest list here"}</span>
          <span className="mt-1 text-sm text-muted">{file ? `${(file.size / 1024).toFixed(1)} KB, click to change` : "or click to choose an .xlsx file"}</span>
          <input
            ref={input}
            id="file"
            name="file"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" name="dryRun" value="1" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} className="accent-basil" />
            Check the file only (send nothing)
          </label>
          <button
            type="submit"
            disabled={busy}
            className="rounded-full bg-basil px-6 py-2.5 font-semibold text-cream shadow-sm transition hover:bg-basil/90 disabled:opacity-60"
          >
            {busy ? "Working..." : dryRun ? "Check file" : "Start RSVPs"}
          </button>
        </div>
      </form>

      {result && (
        <div
          role="status"
          data-testid="upload-result"
          data-status={result.status}
          className={`card p-5 ${result.ok ? "border-basil/40" : "border-red-300 bg-red-50/40"}`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className={`pill ${result.ok ? "bg-basil-soft text-basil" : "bg-red-100 text-red-700"}`}>{result.status.replace(/_/g, " ")}</span>
            {result.eventId && <span className="pill bg-brass-soft text-brass">{result.eventId}</span>}
          </div>
          <p className="mt-3 font-medium">{result.message}</p>

          {result.errors.length > 0 && (
            <div className="mt-3">
              <p className="text-sm font-semibold text-red-700">What needs fixing</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-red-800" data-testid="upload-errors">
                {result.errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          )}
          {result.warnings.length > 0 && (
            <div className="mt-3">
              <p className="text-sm font-semibold text-brass">Worth checking</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink/80">
                {result.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {result.ok && (
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-muted">Guests</dt>
                <dd className="font-semibold">{result.guestCount}</dd>
              </div>
              {result.invitesSent !== undefined && (
                <div>
                  <dt className="text-muted">Invites sent</dt>
                  <dd className="font-semibold">{result.invitesSent}</dd>
                </div>
              )}
              <div>
                <dt className="text-muted">Reminders at</dt>
                <dd className="font-semibold">{result.reminderTimes?.length ? result.reminderTimes.map((t) => ist(t).replace(/^\d+ \w+,? /, "")).join(", ") : "none"}</dd>
              </div>
              <div>
                <dt className="text-muted">RSVPs close</dt>
                <dd className="font-semibold">{ist(result.closesAt)}</dd>
              </div>
            </dl>
          )}
          {result.emailMode && result.emailMode !== "live" && result.status === "STARTED" && (
            <p className="mt-3 text-xs text-brass">Email is in simulated mode: emails are recorded on the event page but not sent.</p>
          )}
          {result.preview && (
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer font-semibold text-basil">Preview the invitation</summary>
              <p className="mt-2 font-semibold">{result.preview.subject}</p>
              <pre className="mt-1 whitespace-pre-wrap rounded-lg bg-cream p-3 font-sans text-ink/80">{result.preview.text}</pre>
            </details>
          )}
          {result.boardPath && (
            <a href={result.boardPath} className="mt-4 inline-block rounded-full border border-basil px-4 py-2 text-sm font-semibold text-basil hover:bg-basil-soft">
              Open the event page &rarr;
            </a>
          )}
        </div>
      )}
    </div>
  );
}
