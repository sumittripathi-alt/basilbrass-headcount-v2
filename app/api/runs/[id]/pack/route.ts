import { getRunView } from "@/lib/engine";
import { cateringPdf } from "@/lib/pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The caterer pack PDF (also attached to the final headcount email). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const view = await getRunView(id);
  if (!view || view.run.status !== "CLOSED") return new Response("The caterer pack is ready once the RSVP window has closed.", { status: 404 });
  const pdf = await cateringPdf(view.run, view.guests);
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="caterer-pack-${view.run.eventId}.pdf"` },
  });
}
