"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Keeps the event page live: runs a safety-net check, then refreshes, every 10 seconds while RSVPs are open. */
export default function LiveRefresh({ runId, open, closesAt }: { runId: string; open: boolean; closesAt: string | null }) {
  const router = useRouter();
  // Starts empty so the server and browser render the same HTML; the clock begins after the page loads.
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(async () => {
      try {
        await fetch(`/api/runs/${runId}/tick`, { method: "POST" });
      } catch {
        /* next round */
      }
      router.refresh();
    }, 10_000);
    return () => {
      clearInterval(clock);
      clearInterval(poll);
    };
  }, [open, runId, router]);

  if (!open || !closesAt) return null;
  if (now === null) return <div className="h-[52px] rounded-2xl bg-basil" />;
  const left = Math.max(0, new Date(closesAt).getTime() - now);
  const m = Math.floor(left / 60000);
  const s = Math.floor((left % 60000) / 1000);
  return (
    <div className="flex items-center justify-between rounded-2xl bg-basil px-5 py-3 text-white">
      <span className="text-sm">{left > 0 ? "RSVP window closes in" : "Closing the window and sending the final headcount..."}</span>
      {left > 0 && (
        <span className="font-mono text-xl">
          {m}:{String(s).padStart(2, "0")}
        </span>
      )}
    </div>
  );
}
