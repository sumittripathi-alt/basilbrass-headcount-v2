import { getRunView } from "@/lib/engine";
import { buildCsv } from "@/lib/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The final headcount as CSV, for the host's own spreadsheet. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const view = await getRunView(id);
  if (!view || view.run.status !== "CLOSED") return new Response("The CSV is ready once the RSVP window has closed.", { status: 404 });
  return new Response(buildCsv(view.guests), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="final-headcount-${view.run.eventId}.csv"` },
  });
}
