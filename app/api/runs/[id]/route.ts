import { json } from "@/lib/http";
import { getRunView } from "@/lib/engine";
import { dietarySummary, headcount } from "@/lib/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Machine-readable status of one event: what the host sees on the event page. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const view = await getRunView(id);
    if (!view) return json({ ok: false, error: "No event with that ID." }, 404);
    const { run, guests } = view;
    const closed = run.status === "CLOSED";
    return json({
      ok: true,
      runId: run.id,
      eventId: run.eventId,
      eventName: run.eventName,
      status: run.status,
      errors: run.errors,
      warnings: run.warnings,
      startedAt: run.startedAt,
      closesAt: run.closesAt,
      closedAt: run.closedAt,
      venueCapacity: run.venueCapacity,
      headcount: closed ? headcount(guests) : null,
      dietary: closed ? dietarySummary(guests) : null,
      finalReport: run.finalReport,
      guests: guests.map((g) => ({
        guestId: g.guestId,
        vip: g.vip,
        state: g.state,
        finalStatus: g.finalStatus,
        seats: g.seats,
        partySize: g.partySize,
        dietary: g.dietary,
        remindersSent: g.remindersSent,
      })),
    });
  } catch (err) {
    return json({ ok: false, error: (err as Error).message }, 500);
  }
}
