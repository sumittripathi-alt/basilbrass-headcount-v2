/**
 * npm run test-file -- you@yourmail.com [output.xlsx]
 * A short live test: you are the host AND the one real guest (a VIP). The other guests use
 * @example.com, which the app never emails. Window 6 minutes, reminders at 2 and 4 minutes.
 * Works with Resend's test sender (onboarding@resend.dev), which only delivers to your own address.
 */
import { writeFileSync } from "node:fs";
import { buildWorkbook, sampleEvent } from "../lib/workbook";

const me = process.argv[2];
const out = process.argv[3] || "test-event.xlsx";
if (!me || !me.includes("@")) {
  console.error("Usage: npm run test-file -- you@yourmail.com [output.xlsx]");
  process.exit(1);
}

const buf = await buildWorkbook({
  guests: [
    { guest_id: "G001", name: "Test Host", email: me, vip: "Yes" },
    { guest_id: "G002", name: "Rohan Mehta", email: "rohan@example.com", vip: "No" },
    { guest_id: "G003", name: "Ananya Kulkarni", email: "ananya@example.com", vip: "No" },
  ],
  event: sampleEvent({ event_id: "EV-TEST", event_name: "Resend Test Dinner", venue_capacity: 10, host_email: me, reminder_gap_minutes: 2, rsvp_window_minutes: 6 }),
});
writeFileSync(out, buf);
console.log(`Wrote ${out}`);
