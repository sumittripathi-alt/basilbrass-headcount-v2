import ExcelJS from "exceljs";

/**
 * Reads the uploaded workbook and checks it against the brief.
 * Errors stop the run (nothing goes to guests); warnings are passed on to the host.
 */

export type RosterGuest = { guestId: string; name: string; email: string; vip: boolean; rowOrder: number };
export type RosterEvent = {
  eventId: string;
  eventName: string;
  venueCapacity: number;
  hostEmail: string;
  reminderGapMinutes: number;
  rsvpWindowMinutes: number;
};

export type RosterResult = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  /** Whatever could be read, even when there are errors (used to tell the host). */
  event: Partial<RosterEvent>;
  guests: RosterGuest[];
};

const EMAIL_RE = /^[^\s@<>(),;:"\[\]]+@[^\s@<>(),;:"\[\]]+\.[^\s@<>(),;:"\[\]]{2,}$/;
export const isEmail = (s: string) => EMAIL_RE.test(s);

const GUEST_COLS = ["guest_id", "name", "email", "vip"] as const;
const EVENT_COLS = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"] as const;

/** "Guest ID", "guest-id ", "GuestID" -> "guest_id" */
function normHeader(h: string): string {
  const s = h.trim().toLowerCase().replace(/[\s\-.]+/g, "_").replace(/[^a-z0-9_]/g, "");
  const aliases: Record<string, string> = {
    guestid: "guest_id", id: "guest_id", guest: "guest_id",
    email_address: "email", e_mail: "email", mail: "email",
    is_vip: "vip", vip_yn: "vip", guest_name: "name", full_name: "name",
    eventid: "event_id", event: "event_id", eventname: "event_name", name: "name",
    capacity: "venue_capacity", venuecapacity: "venue_capacity",
    hostemail: "host_email", host: "host_email", host_email_address: "host_email",
    reminder_gap: "reminder_gap_minutes", reminder_gap_mins: "reminder_gap_minutes", reminder_minutes: "reminder_gap_minutes",
    rsvp_window: "rsvp_window_minutes", rsvp_window_mins: "rsvp_window_minutes", window_minutes: "rsvp_window_minutes",
  };
  return aliases[s] ?? s;
}

/** Turns any ExcelJS cell value (hyperlink, rich text, formula, date, number) into trimmed text. */
export function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if ("error" in o) return "";
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((r) => r.text).join("").trim();
    if ("text" in o && o.text !== undefined) return cellText(o.text as ExcelJS.CellValue);
    if ("hyperlink" in o && typeof o.hyperlink === "string") return o.hyperlink.replace(/^mailto:/i, "").trim();
    if ("result" in o) return cellText(o.result as ExcelJS.CellValue);
  }
  return String(v).trim();
}

function cleanEmail(s: string): string {
  return s.replace(/^mailto:/i, "").replace(/^<|>$/g, "").trim().toLowerCase();
}

function parseVip(raw: string): boolean | null {
  const s = raw.trim().toLowerCase();
  if (["yes", "y", "true", "1", "vip", "x", "✓", "✔"].includes(s)) return true;
  if (["", "no", "n", "false", "0", "-", "none"].includes(s)) return false;
  return null;
}

function parseWholeNumber(raw: string): number | null {
  const s = raw.replace(/,/g, "").trim();
  if (!/^\d+(\.0+)?$/.test(s)) return null;
  return Number.parseInt(s, 10);
}

type Sheet = { headers: string[]; rows: { rowNumber: number; values: Record<string, string> }[] };

function readSheet(ws: ExcelJS.Worksheet): Sheet {
  // Find the header row: the first row with at least two non-empty cells.
  let headerRowNumber = 0;
  let headers: string[] = [];
  for (let r = 1; r <= Math.min(ws.rowCount, 10); r++) {
    const row = ws.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= Math.max(row.cellCount, 1); c++) cells[c - 1] = cellText(row.getCell(c).value);
    if (cells.filter(Boolean).length >= 2) {
      headerRowNumber = r;
      headers = cells.map((h) => (h ? normHeader(h) : ""));
      break;
    }
  }
  const rows: Sheet["rows"] = [];
  if (!headerRowNumber) return { headers, rows };
  for (let r = headerRowNumber + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const values: Record<string, string> = {};
    let any = false;
    headers.forEach((h, i) => {
      if (!h) return;
      const t = cellText(row.getCell(i + 1).value);
      if (t) any = true;
      if (!(h in values) || !values[h]) values[h] = t;
    });
    if (any) rows.push({ rowNumber: r, values });
  }
  return { headers, rows };
}

function findSheet(wb: ExcelJS.Workbook, kind: "guest" | "event"): ExcelJS.Worksheet | undefined {
  const sheets = wb.worksheets.filter((ws) => ws.state !== "veryHidden");
  const named = (re: RegExp) => sheets.find((ws) => re.test(ws.name.trim()));
  if (kind === "guest") return named(/^guests?$/i) ?? named(/guest|roster|invitee|attendee/i);
  return named(/^events?$/i) ?? named(/event|detail|setting/i);
}

export async function readRoster(buf: Buffer | ArrayBuffer | Uint8Array): Promise<RosterResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const result: RosterResult = { ok: false, errors, warnings, event: {}, guests: [] };

  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  if (!bytes || bytes.byteLength === 0) {
    errors.push("The file is empty.");
    return result;
  }
  // .xlsx files are zip archives and start with "PK".
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    const head = Buffer.from(bytes.slice(0, 8)).toString("hex");
    errors.push(
      head.startsWith("d0cf11e0")
        ? "This is an old .xls file. Please save it as .xlsx (Excel Workbook) using the Basil & Brass template and upload again."
        : "This isn't an Excel .xlsx file. Please upload the guest list using the Basil & Brass template (.xlsx).",
    );
    return result;
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  } catch {
    errors.push("The Excel file couldn't be opened. It may be damaged or password-protected. Please re-save it as .xlsx and upload again.");
    return result;
  }

  const guestWs = findSheet(wb, "guest");
  const eventWs = findSheet(wb, "event");
  const sheetNames = wb.worksheets.map((w) => `"${w.name}"`).join(", ") || "none";
  if (!guestWs) errors.push(`The "Guests" sheet is missing. Sheets found: ${sheetNames}.`);
  if (!eventWs) errors.push(`The "Event" sheet is missing. Sheets found: ${sheetNames}.`);

  // ---------- Event sheet ----------
  if (eventWs) {
    const sheet = readSheet(eventWs);
    const missing = EVENT_COLS.filter((c) => !sheet.headers.includes(c));
    if (sheet.headers.length === 0) {
      errors.push('The "Event" sheet is empty. It needs a header row and one row of event details.');
    } else if (missing.length) {
      errors.push(`The "Event" sheet is missing these columns: ${missing.join(", ")}.`);
    }
    if (sheet.headers.length && sheet.rows.length === 0) {
      errors.push('The "Event" sheet has no event details under the header row.');
    } else if (sheet.rows.length > 1) {
      errors.push(`The "Event" sheet should have one event row but has ${sheet.rows.length}. Upload one file per event.`);
    }
    const row = sheet.rows[0]?.values;
    if (row) {
      const ev = result.event;
      ev.eventId = row.event_id?.trim() || undefined;
      ev.eventName = row.event_name?.trim() || undefined;
      const host = cleanEmail(row.host_email ?? "");
      ev.hostEmail = host || undefined;

      if (!ev.eventId) errors.push("The event has no event_id.");
      else if (!/^[A-Za-z0-9][A-Za-z0-9_\-./ ]{0,39}$/.test(ev.eventId))
        errors.push(`The event_id "${ev.eventId}" isn't usable. Use letters, numbers and dashes, e.g. EV-01.`);
      if (!ev.eventName) warnings.push("The event has no event_name; emails will use the event ID instead.");
      if (!host) errors.push("The event has no host_email, so there is nobody to send the headcount to.");
      else if (!isEmail(host)) errors.push(`The host_email "${row.host_email}" isn't a valid email address.`);

      const numField = (key: "venue_capacity" | "reminder_gap_minutes" | "rsvp_window_minutes", label: string) => {
        const raw = row[key] ?? "";
        if (!raw) {
          errors.push(`The event has no ${key} (${label}).`);
          return undefined;
        }
        const n = parseWholeNumber(raw);
        if (n === null) errors.push(`The ${key} "${raw}" isn't a whole number.`);
        else if (n <= 0) errors.push(`The ${key} must be more than 0 (it is ${n}).`);
        else return n;
        return undefined;
      };
      ev.venueCapacity = numField("venue_capacity", "how many people the venue holds");
      ev.reminderGapMinutes = numField("reminder_gap_minutes", "minutes to wait before a reminder");
      ev.rsvpWindowMinutes = numField("rsvp_window_minutes", "minutes until the RSVP window closes");

      if (ev.reminderGapMinutes && ev.rsvpWindowMinutes) {
        if (ev.reminderGapMinutes >= ev.rsvpWindowMinutes)
          warnings.push(
            `The reminder gap (${ev.reminderGapMinutes} min) is not shorter than the RSVP window (${ev.rsvpWindowMinutes} min), so no reminders will go out.`,
          );
        else if (ev.reminderGapMinutes * 2 >= ev.rsvpWindowMinutes)
          warnings.push(`Only one reminder fits inside the ${ev.rsvpWindowMinutes}-minute window.`);
      }
      if (ev.rsvpWindowMinutes && ev.rsvpWindowMinutes > 120)
        warnings.push(`The RSVP window is ${ev.rsvpWindowMinutes} minutes, longer than the usual two hours. The final headcount will arrive when it closes.`);
      if (ev.rsvpWindowMinutes && ev.rsvpWindowMinutes > 60 * 24 * 14)
        errors.push(`The RSVP window of ${ev.rsvpWindowMinutes} minutes is more than 14 days. Please check the number.`);
    }
  }

  // ---------- Guests sheet ----------
  if (guestWs) {
    const sheet = readSheet(guestWs);
    const missing = GUEST_COLS.filter((c) => c !== "name" && c !== "vip" && !sheet.headers.includes(c));
    if (sheet.headers.length === 0 || sheet.rows.length === 0) {
      errors.push("The guest list is empty. Add at least one guest to the \"Guests\" sheet.");
    } else if (missing.length) {
      errors.push(`The "Guests" sheet is missing these columns: ${missing.join(", ")}.`);
    } else {
      if (!sheet.headers.includes("vip")) warnings.push('The "Guests" sheet has no vip column, so nobody is treated as a VIP.');
      const seenIds = new Map<string, number>();
      const seenEmails = new Map<string, number>();
      sheet.rows.forEach(({ rowNumber, values }, i) => {
        const guestId = (values.guest_id ?? "").trim();
        const name = (values.name ?? "").trim();
        const rawEmail = values.email ?? "";
        const email = cleanEmail(rawEmail);
        const label = guestId ? `Guest ${guestId} (row ${rowNumber})` : `Row ${rowNumber}${name ? ` (${name})` : ""}`;

        if (!guestId) errors.push(`${label} has no guest_id.`);
        else if (seenIds.has(guestId.toUpperCase()))
          errors.push(`Guest ID ${guestId} appears twice (rows ${seenIds.get(guestId.toUpperCase())} and ${rowNumber}).`);
        else seenIds.set(guestId.toUpperCase(), rowNumber);

        if (!email) errors.push(`${label} has no email address.`);
        else if (!isEmail(email)) errors.push(`${label} has an invalid email address: "${rawEmail}".`);
        else if (seenEmails.has(email))
          errors.push(`The email ${email} is used by two guests (rows ${seenEmails.get(email)} and ${rowNumber}). Each guest needs their own email.`);
        else seenEmails.set(email, rowNumber);

        if (!name) warnings.push(`${label} has no name; emails will greet them without one.`);

        const vip = parseVip(values.vip ?? "");
        if (vip === null) errors.push(`${label} has a vip value "${values.vip}" that isn't Yes or No.`);

        result.guests.push({ guestId, name, email, vip: vip ?? false, rowOrder: i });
      });
      if (result.guests.length > 1000) errors.push(`The guest list has ${result.guests.length} guests; the limit is 1000 per event.`);
    }
  }

  const ev = result.event;
  if (ev.hostEmail && result.guests.some((g) => g.email === ev.hostEmail))
    warnings.push("The host's email is also on the guest list; that person will get guest emails too.");
  if (ev.venueCapacity && result.guests.length && result.guests.length > ev.venueCapacity)
    warnings.push(`There are ${result.guests.length} guests for ${ev.venueCapacity} seats, so some may end up on the waitlist.`);

  result.ok = errors.length === 0;
  return result;
}

/** Domains reserved for documentation and tests. Mail to them can never arrive. */
export function isReservedDomain(email: string): boolean {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  return (
    /^(example\.(com|org|net)|.*\.example(\.com|\.org|\.net)?)$/.test(domain) ||
    /\.(test|invalid|localhost|example|local)$/.test(domain) ||
    domain === "localhost"
  );
}
