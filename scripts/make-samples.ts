/**
 * npm run samples
 * Writes example guest lists to samples/: one good file for demos and one file per error case.
 * Pass your own inbox to receive the demo emails:  npm run samples -- you@gmail.com
 * (guests become you+g001@gmail.com, you+g002@gmail.com, ... and you are the host)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { buildWorkbook, sampleEvent, type WbGuest } from "../lib/workbook";

const me = process.argv[2];
const addr = (tag: string) => {
  if (!me) return `${tag}@example.com`;
  const [user, domain] = me.split("@");
  return `${user}+${tag}@${domain}`;
};

const demoGuests: WbGuest[] = [
  { guest_id: "G001", name: "Neha Joshi", email: addr("g001"), vip: "Yes" },
  { guest_id: "G002", name: "Rohan Mehta", email: addr("g002"), vip: "No" },
  { guest_id: "G003", name: "Ananya Kulkarni", email: addr("g003"), vip: "No" },
  { guest_id: "G004", name: "Vikram Shah", email: addr("g004"), vip: "Yes" },
  { guest_id: "G005", name: "Priya Deshpande", email: addr("g005"), vip: "No" },
  { guest_id: "G006", name: "Arjun Nair", email: addr("g006"), vip: "No" },
];

const files: [string, Parameters<typeof buildWorkbook>[0]][] = [
  // 6 seats, 6-minute window, reminders at 2 and 4 minutes: a full demo in under 10 minutes.
  ["demo-EV-DEMO.xlsx", { guests: demoGuests, event: sampleEvent({ event_id: "EV-DEMO", event_name: "Demo Client Dinner", venue_capacity: 6, host_email: me ?? "host@example.com", reminder_gap_minutes: 2, rsvp_window_minutes: 6 }) }],
  ["valid-EV-01-template-format.xlsx", { guests: demoGuests, event: sampleEvent() }],
  ["invalid-missing-guests-sheet.xlsx", { guests: null, event: sampleEvent() }],
  ["invalid-missing-event-sheet.xlsx", { guests: demoGuests, event: null }],
  ["invalid-empty-guest-list.xlsx", { guests: [], event: sampleEvent() }],
  ["invalid-guest-without-email.xlsx", { guests: [demoGuests[0], { guest_id: "G002", name: "Rohan Mehta", email: "", vip: "No" }], event: sampleEvent() }],
  ["invalid-no-host-email.xlsx", { guests: demoGuests, event: sampleEvent({ host_email: "" }) }],
  ["invalid-bad-numbers.xlsx", { guests: demoGuests, event: sampleEvent({ venue_capacity: "sixty", rsvp_window_minutes: 0 }) }],
  ["invalid-duplicate-guest.xlsx", { guests: [demoGuests[0], { ...demoGuests[1], guest_id: "G001" }], event: sampleEvent() }],
];

mkdirSync("samples", { recursive: true });
for (const [name, opts] of files) {
  writeFileSync(`samples/${name}`, await buildWorkbook(opts));
  console.log(`samples/${name}`);
}
