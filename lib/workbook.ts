import ExcelJS from "exceljs";

/** Builds a workbook in the Basil & Brass template format. Used by tests, sample files and the smoke test. */
export type WbGuest = { guest_id?: unknown; name?: unknown; email?: unknown; vip?: unknown };
export type WbEvent = {
  event_id?: unknown;
  event_name?: unknown;
  venue_capacity?: unknown;
  host_email?: unknown;
  reminder_gap_minutes?: unknown;
  rsvp_window_minutes?: unknown;
};

export async function buildWorkbook(opts: {
  guests?: WbGuest[] | null;
  event?: WbEvent | WbEvent[] | null;
  guestSheetName?: string;
  eventSheetName?: string;
  guestHeaders?: string[];
  eventHeaders?: string[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const gh = opts.guestHeaders ?? ["guest_id", "name", "email", "vip"];
  const eh = opts.eventHeaders ?? ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
  if (opts.guests !== null) {
    const ws = wb.addWorksheet(opts.guestSheetName ?? "Guests");
    ws.addRow(gh);
    for (const g of opts.guests ?? []) ws.addRow(gh.map((h) => (g as Record<string, unknown>)[h] ?? null));
  }
  if (opts.event !== null) {
    const ws = wb.addWorksheet(opts.eventSheetName ?? "Event");
    ws.addRow(eh);
    const evs = Array.isArray(opts.event) ? opts.event : opts.event ? [opts.event] : [];
    for (const e of evs) ws.addRow(eh.map((h) => (e as Record<string, unknown>)[h] ?? null));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const sampleEvent = (over: WbEvent = {}): WbEvent => ({
  event_id: "EV-01",
  event_name: "Annual Client Dinner",
  venue_capacity: 60,
  host_email: "host@example.com",
  reminder_gap_minutes: 15,
  rsvp_window_minutes: 45,
  ...over,
});
