import { buildWorkbook, type WbGuest } from "./workbook";

/**
 * The guided demo: a sample dinner whose guests use reserved test addresses, so nothing is ever
 * emailed to them (sends are recorded as "skipped"). Only the host email can be real.
 */
export const DEMO_FILE = "guided-demo.xlsx";

export const DEMO_GUESTS: (WbGuest & { reply: string | null; note: string })[] = [
  { guest_id: "G001", name: "Neha Joshi", email: "neha@example.com", vip: "Yes", reply: "Yes, I'll be there with my husband. He's Jain.", note: "VIP, plus-one, Jain" },
  { guest_id: "G002", name: "Rohan Mehta", email: "rohan@example.com", vip: "No", reply: "Haan, aa raha hoon! Veg khana please.", note: "Hinglish" },
  { guest_id: "G003", name: "Ananya Kulkarni", email: "ananya@example.com", vip: "No", reply: "maybe, let me check my calendar", note: "Unclear: gets one clarifying email" },
  { guest_id: "G004", name: "Vikram Shah", email: "vikram@example.com", vip: "Yes", reply: null, note: "VIP who never replies: ESCALATION" },
  { guest_id: "G005", name: "Priya Deshpande", email: "priya@example.com", vip: "No", reply: "Yes! Bringing 40 friends lol", note: "Absurd party: asked to confirm" },
  { guest_id: "G006", name: "Arjun Nair", email: "arjun@example.com", vip: "No", reply: "Please remove me from this list.", note: "Opt-out: never emailed again" },
  { guest_id: "G007", name: "Kavya Iyer", email: "kavya@example.com", vip: "No", reply: "Coming with my two kids. One has a peanut allergy.", note: "Party of 3, allergy" },
  { guest_id: "G008", name: "Farhan Ali", email: "farhan@example.com", vip: "No", reply: "Count me in, just me.", note: "Last in line: waitlisted" },
];

/** Second reply for the guest who was unclear, sent after the clarifying email. */
export const DEMO_FOLLOW_UP = { guestId: "G003", reply: "Sorry, can't make it after all." };

export const DEMO_CAPACITY = 6;

export function demoWorkbook(hostEmail: string): Promise<Buffer> {
  return buildWorkbook({
    guests: DEMO_GUESTS.map(({ guest_id, name, email, vip }) => ({ guest_id, name, email, vip })),
    event: {
      event_id: "EV-DEMO",
      event_name: "Guided demo: Client dinner",
      venue_capacity: DEMO_CAPACITY,
      host_email: hostEmail,
      reminder_gap_minutes: 2,
      rsvp_window_minutes: 5,
    },
  });
}
