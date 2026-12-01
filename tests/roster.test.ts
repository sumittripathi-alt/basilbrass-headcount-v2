import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { readRoster } from "@/lib/roster";
import { buildWorkbook, sampleEvent } from "@/lib/workbook";

const G = (id: string, email: string, vip = "No", name = `Guest ${id}`) => ({ guest_id: id, name, email, vip });

describe("reading the guest list", () => {
  it("reads the official template", async () => {
    const path = "samples/BasilBrass_Input_Template.xlsx";
    if (!existsSync(path)) return;
    const r = await readRoster(readFileSync(path));
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.event).toMatchObject({ eventId: "EV-01", venueCapacity: 60, hostEmail: "host@example.com", reminderGapMinutes: 15, rsvpWindowMinutes: 45 });
    expect(r.guests[0]).toMatchObject({ guestId: "G001", name: "Neha Joshi", email: "neha.joshi@example.com", vip: true });
  });

  it("accepts a valid file", async () => {
    const buf = await buildWorkbook({ guests: [G("G001", "a@x.com", "Yes"), G("G002", "B@X.com", "no")], event: sampleEvent() });
    const r = await readRoster(buf);
    expect(r.ok).toBe(true);
    expect(r.guests.map((g) => [g.guestId, g.email, g.vip])).toEqual([
      ["G001", "a@x.com", true],
      ["G002", "b@x.com", false],
    ]);
  });

  it("rejects a missing Guests sheet", async () => {
    const r = await readRoster(await buildWorkbook({ guests: null, event: sampleEvent() }));
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/"Guests" sheet is missing/);
  });

  it("rejects a missing Event sheet", async () => {
    const r = await readRoster(await buildWorkbook({ guests: [G("G001", "a@x.com")], event: null }));
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/"Event" sheet is missing/);
  });

  it("rejects an empty guest list", async () => {
    const r = await readRoster(await buildWorkbook({ guests: [], event: sampleEvent() }));
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/guest list is empty/);
  });

  it("rejects a guest with no email, naming the guest", async () => {
    const r = await readRoster(await buildWorkbook({ guests: [G("G001", "a@x.com"), G("G002", "")], event: sampleEvent() }));
    expect(r.ok).toBe(false);
    expect(r.errors).toContain("Guest G002 (row 3) has no email address.");
  });

  it("rejects an event with no host email", async () => {
    const r = await readRoster(await buildWorkbook({ guests: [G("G001", "a@x.com")], event: sampleEvent({ host_email: "" }) }));
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/no host_email/);
  });

  it("catches other nonsense: bad email, duplicate IDs, duplicate emails, bad numbers, bad vip", async () => {
    const r = await readRoster(
      await buildWorkbook({
        guests: [G("G001", "a@x.com"), G("G001", "b@x.com"), G("G003", "a@x.com"), G("G004", "not-an-email"), G("G005", "e@x.com", "sometimes")],
        event: sampleEvent({ venue_capacity: "sixty", reminder_gap_minutes: 0, rsvp_window_minutes: -5 }),
      }),
    );
    const all = r.errors.join("\n");
    expect(all).toMatch(/Guest ID G001 appears twice/);
    expect(all).toMatch(/a@x.com is used by two guests/);
    expect(all).toMatch(/invalid email address: "not-an-email"/);
    expect(all).toMatch(/vip value "sometimes"/);
    expect(all).toMatch(/venue_capacity "sixty" isn't a whole number/);
    expect(all).toMatch(/reminder_gap_minutes must be more than 0/);
    expect(all).toMatch(/rsvp_window_minutes "-5" isn't a whole number|rsvp_window_minutes must be more than 0/);
  });

  it("rejects files that aren't xlsx", async () => {
    expect((await readRoster(Buffer.from("guest_id,name\nG001,A"))).errors[0]).toMatch(/isn't an Excel .xlsx file/);
    expect((await readRoster(Buffer.alloc(0))).errors[0]).toMatch(/empty/);
    expect((await readRoster(Buffer.from("PK\x03\x04garbage"))).errors[0]).toMatch(/couldn't be opened/);
  });

  it("tolerates messy headers, sheet names and hyperlinked emails", async () => {
    const buf = await buildWorkbook({
      guestSheetName: "guests ",
      eventSheetName: "EVENT",
      guestHeaders: ["Guest ID", "Name", "Email", "VIP"],
      guests: [{ "Guest ID": "G001", Name: "A", Email: { text: "a@x.com", hyperlink: "mailto:a@x.com" }, VIP: "Y" }] as never,
      event: sampleEvent({ venue_capacity: "60" }),
    });
    const r = await readRoster(buf);
    expect(r.errors).toEqual([]);
    expect(r.guests[0]).toMatchObject({ guestId: "G001", email: "a@x.com", vip: true });
  });

  it("warns (without blocking) when the gap leaves no room for reminders or the window is long", async () => {
    const r = await readRoster(await buildWorkbook({ guests: [G("G001", "a@x.com")], event: sampleEvent({ reminder_gap_minutes: 60, rsvp_window_minutes: 180 }) }));
    expect(r.ok).toBe(true);
    expect(r.warnings.join(" ")).toMatch(/longer than the usual two hours/);
  });
});
