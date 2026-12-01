import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Guest, Run } from "./db/schema";
import { allergyList, dietarySummary, headcount } from "./report";
import { istTime } from "./emails";

/** The standard PDF fonts only cover basic Latin, so anything else is swapped out instead of crashing. */
const safe = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/₹/g, "Rs ")
    .replace(/[^\x20-\x7E]/g, "?");

/** One-page-or-more "caterer pack" the host can forward. The app itself never contacts the caterer. */
export async function cateringPdf(run: Run, guestsIn: Guest[]): Promise<Buffer> {
  const guests = [...guestsIn].sort((a, b) => a.rowOrder - b.rowOrder);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const basil = rgb(0.2, 0.33, 0.22);
  const brass = rgb(0.66, 0.5, 0.2);

  let page: PDFPage = doc.addPage([595, 842]);
  let y = 800;
  const write = (text: string, opts: { f?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; x?: number } = {}) => {
    const size = opts.size ?? 11;
    if (y < 60) {
      page = doc.addPage([595, 842]);
      y = 800;
    }
    page.drawText(safe(text), { x: opts.x ?? 50, y, size, font: opts.f ?? font, color: opts.color ?? rgb(0.1, 0.1, 0.1) });
    y -= size + 7;
  };

  const total = headcount(guests);
  const diet = dietarySummary(guests);
  write("Basil & Brass Events", { f: bold, size: 20, color: basil });
  write("Caterer pack", { f: bold, size: 14, color: brass });
  y -= 6;
  write(`Event: ${run.eventId}${run.eventName ? ` - ${run.eventName}` : ""}`);
  write(`RSVPs closed: ${run.closedAt ? istTime(run.closedAt) : "-"}`);
  y -= 6;
  write(`Final headcount: ${total}`, { f: bold, size: 16, color: basil });
  y -= 4;
  write("Dietary requirements", { f: bold, size: 13 });
  for (const d of diet.counts) write(`${d.requirement}: ${d.count}`, { x: 64 });
  write(`No dietary requirement: ${diet.noRequirement}`, { x: 64 });
  const allergies = allergyList(guests);
  if (allergies.length) {
    y -= 8;
    write("Allergies - please confirm with the host", { f: bold, size: 13, color: rgb(0.7, 0.1, 0.1) });
    for (const a of allergies) write(`${a.guestId}: ${a.items.join(", ")}`, { x: 64 });
  }
  y -= 8;
  write("Confirmed guests", { f: bold, size: 13 });
  write("ID        Seats   Dietary", { f: bold, size: 10, x: 64 });
  for (const g of guests.filter((x) => x.finalStatus === "ATTENDING")) {
    const dietText = g.dietary.map((d) => `${d.requirement}${d.count > 1 ? ` x${d.count}` : ""}`).join(", ") || "-";
    write(`${g.guestId.padEnd(10)}${String(g.seats).padEnd(8)}${dietText}`, { size: 10, x: 64 });
  }
  y -= 10;
  write("Prepared automatically from guests' email replies. Please confirm numbers with the host.", { size: 9, color: rgb(0.4, 0.4, 0.4) });
  return Buffer.from(await doc.save());
}
