"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Demo tool: type a reply as if a guest had emailed it. It goes through the same reader and rules as a real email. */
export default function SimulateReply({ runId, guests }: { runId: string; guests: { guestId: string; name: string }[] }) {
  const router = useRouter();
  const [guestId, setGuestId] = useState(guests[0]?.guestId ?? "");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setOut(null);
    try {
      const res = await fetch(`/api/runs/${runId}/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guestId, text }),
      });
      const data = (await res.json()) as { outcome?: string; error?: string };
      setOut(data.error ? `Error: ${data.error}` : `${guestId}: ${data.outcome}`);
      setText("");
      router.refresh();
    } catch (err) {
      setOut(`Error: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-4">
      <h2 className="font-display text-xl text-basil">Simulate a guest reply</h2>
      <p className="text-xs text-muted">For demos. Uses exactly the same reading and rules as a real email reply.</p>
      <form onSubmit={send} className="mt-3 space-y-2">
        <select value={guestId} onChange={(e) => setGuestId(e.target.value)} className="w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm">
          {guests.map((g) => (
            <option key={g.guestId} value={g.guestId}>
              {g.guestId} {g.name}
            </option>
          ))}
        </select>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          placeholder={'e.g. "Will bring my wife, she\'s Jain"'}
          className="w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm"
        />
        <button disabled={busy} className="rounded-full bg-basil px-4 py-2 text-sm font-semibold text-cream disabled:opacity-60">
          {busy ? "Reading..." : "Send reply"}
        </button>
      </form>
      {out && <p className="mt-2 text-sm">{out}</p>}
    </section>
  );
}
