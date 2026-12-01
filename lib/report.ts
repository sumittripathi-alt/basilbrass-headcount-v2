import type { Guest, Run, FinalStatus } from "./db/schema";

export type DietCount = { requirement: string; count: number };

export function dietarySummary(guests: Guest[]): { counts: DietCount[]; noRequirement: number } {
  const map = new Map<string, number>();
  let people = 0;
  let tagged = 0;
  for (const g of guests) {
    if (g.finalStatus !== "ATTENDING") continue;
    people += g.seats;
    let inParty = 0;
    for (const d of g.dietary) {
      const c = Math.min(d.count, g.seats);
      map.set(d.requirement, (map.get(d.requirement) ?? 0) + c);
      inParty += c;
    }
    tagged += Math.min(inParty, g.seats);
  }
  const counts = [...map.entries()]
    .map(([requirement, count]) => ({ requirement, count }))
    .sort((a, b) => b.count - a.count || a.requirement.localeCompare(b.requirement));
  return { counts, noRequirement: Math.max(0, people - tagged) };
}

/** Attending guests with an allergy, for the caterer pack. Allergies are safety-critical, so they are listed per guest. */
export function allergyList(guests: Guest[]): { guestId: string; items: string[] }[] {
  return guests
    .filter((g) => g.finalStatus === "ATTENDING")
    .map((g) => ({ guestId: g.guestId, items: g.dietary.filter((d) => /allerg/i.test(d.requirement)).map((d) => `${d.requirement}${d.count > 1 ? ` x${d.count}` : ""}`) }))
    .filter((a) => a.items.length > 0);
}

export function headcount(guests: Guest[]): number {
  return guests.reduce((n, g) => n + (g.finalStatus === "ATTENDING" ? g.seats : 0), 0);
}

/** The body of the "Final headcount" email. The first block is the exact format from the brief. */
export function buildFinalReport(run: Run, guestsIn: Guest[], extras: { escalated: string[]; boardUrl: string | null; pdfAttached: boolean }): string {
  const guests = [...guestsIn].sort((a, b) => a.rowOrder - b.rowOrder);
  const lines = guests.map((g) => `${g.guestId} | ${g.finalStatus ?? "NO_REPLY"} | ${g.finalStatus === "ATTENDING" ? g.seats : 0}`);
  const total = headcount(guests);
  const diet = dietarySummary(guests);

  const waitlistedVips = guests.filter((g) => g.vip && g.finalStatus === "WAITLISTED").map((g) => g.guestId);
  const count = (s: FinalStatus) => guests.filter((g) => g.finalStatus === s).length;
  const notes: string[] = [];
  for (const g of guests) {
    const vip = g.vip ? " (VIP)" : "";
    if (g.state === "OPTED_OUT") notes.push(`${g.guestId} asked not to be contacted (counted as DECLINED).`);
    else if (g.state === "UNDELIVERABLE") notes.push(`${g.guestId}: email could not be delivered${g.undeliverableReason ? ` (${g.undeliverableReason})` : ""}.`);
    else if (g.state === "UNCLEAR") notes.push(`${g.guestId}${vip} was still unclear when the window closed (counted as not attending).`);
    else if (g.state === "NO" && g.clarifySentAt) notes.push(`${g.guestId}${vip} was still unclear after our clarifying email (counted as not attending).`);
    if (g.finalStatus === "ATTENDING" && g.readBy === "gemini" && (g.readConfidence ?? 100) < 70)
      notes.push(`${g.guestId}: reply read with lower confidence. Their words: "${(g.lastReplyText ?? "").slice(0, 120).replace(/\s+/g, " ")}"`);
  }

  const head = [
    ...lines,
    "",
    `Total headcount: ${total}`,
    "",
    "Dietary requirements:",
    ...diet.counts.map((d) => `${d.requirement}: ${d.count}`),
    `No dietary requirement: ${diet.noRequirement}`,
    "",
    "---",
  ];
  const tail = [
    `Event: ${run.eventId}${run.eventName ? ` - ${run.eventName}` : ""}`,
    `Venue capacity: ${run.venueCapacity} (${total} seats used, ${Math.max(0, (run.venueCapacity ?? 0) - total)} free)`,
    `Guests: ${count("ATTENDING")} attending, ${count("WAITLISTED")} waitlisted, ${count("DECLINED")} declined, ${count("NO_REPLY")} no reply`,
    waitlistedVips.length ? `VIPs on the waitlist (venue full): ${waitlistedVips.join(", ")}` : "",
    extras.escalated.length ? `VIPs who didn't reply (sent to you separately as ESCALATION): ${extras.escalated.join(", ")}` : "",
    notes.length ? `Notes:\n${notes.map((n) => `- ${n}`).join("\n")}` : "",
    extras.pdfAttached ? "A caterer pack (PDF) is attached for you to forward." : "",
    extras.boardUrl ? `Event page: ${extras.boardUrl}` : "",
  ].filter(Boolean);
  return [...head, ...tail].join("\n") + "\n";
}

/** The final headcount as a spreadsheet-friendly CSV: one row per guest, in upload order. */
export function buildCsv(guestsIn: Guest[]): string {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [...guestsIn]
    .sort((a, b) => a.rowOrder - b.rowOrder)
    .map((g) => {
      const status = g.finalStatus ?? "NO_REPLY";
      const diet = status === "ATTENDING" ? g.dietary.map((d) => `${d.requirement} x${Math.min(d.count, g.seats)}`).join("; ") : "";
      return [g.guestId, g.name ?? "", g.email, g.vip ? "Yes" : "No", status, status === "ATTENDING" ? g.seats : 0, diet];
    });
  return [["guest_id", "name", "email", "vip", "status", "seats", "dietary"], ...rows].map((r) => r.map(cell).join(",")).join("\n") + "\n";
}
