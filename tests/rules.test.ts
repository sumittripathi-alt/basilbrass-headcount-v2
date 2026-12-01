import { describe, expect, it } from "vitest";
import { canonicalDietary, isOptOut, readWithRules, stripQuoted } from "@/lib/ai/rules";
import { allocateSeats } from "@/lib/allocate";

const read = (t: string, name?: string) => readWithRules(t, { guestName: name });

describe("keyword reader (fallback when Gemini is unavailable)", () => {
  it.each([
    ["Yes, I'll be there!", "yes", 0],
    ["will bring my wife", "yes", 1],
    ["Count me in, +2", "yes", 2],
    ["Yes, coming with my husband and my son", "yes", 2],
    ["Haan, aaunga. Biwi ke saath", "yes", 0],
    ["Sorry, can't make it", "no", 0],
    ["No, I'm out of town that week", "no", 0],
    ["Nahi aa paunga, sorry", "no", 0],
    ["maybe, let me check", "unclear", 0],
    ["Shayad, will confirm tomorrow", "unclear", 0],
    ["What's the dress code?", "unclear", 0],
    ["Yes! Coming with family", "unclear", 0],
  ])("%s -> %s (+%i)", (text, intent, plus) => {
    const r = read(text);
    expect(r.intent).toBe(intent);
    if (intent === "yes") expect(r.plusOnes).toBe(plus);
  });

  it.each(["Please remove me from this list", "STOP", "unsubscribe", "Leave me alone please", "Don't email me again", "mujhe mail mat bhejo"])(
    "opt-out: %s",
    (t) => {
      expect(isOptOut(t)).toBe(true);
      expect(read(t).intent).toBe("opt_out");
    },
  );

  it("does not treat a normal reply as opt-out", () => {
    expect(isOptOut("Yes I'll come, can't stop smiling")).toBe(false);
    expect(isOptOut("Yes, see you there")).toBe(false);
  });

  it("reads dietary needs and ignores the guest's surname", () => {
    const r = read("Yes, I'll come with my wife. We're both vegetarian.\n\nRegards,\nAsmi Jain", "Asmi Jain");
    expect(r.intent).toBe("yes");
    expect(r.plusOnes).toBe(1);
    expect(r.dietary).toEqual([{ requirement: "Vegetarian", count: 2 }]);
  });

  it("'no dietary restrictions' is not a no", () => {
    const r = read("Yes I'll attend. No dietary restrictions.");
    expect(r.intent).toBe("yes");
    expect(r.dietary).toEqual([]);
  });

  it("ignores the quoted invitation below the reply", () => {
    const t = "Yes, just me.\n\nOn Mon, 1 Dec 2026 at 10:00, Basil & Brass <rsvp@x.in> wrote:\n> Are you coming? Reply stop to opt out. Jain food available.";
    expect(stripQuoted(t)).toBe("Yes, just me.");
    const r = read(t);
    expect(r.intent).toBe("yes");
    expect(r.dietary).toEqual([]);
  });

  it("normalises dietary labels", () => {
    expect(canonicalDietary("pure veg")).toBe("Vegetarian");
    expect(canonicalDietary("JAIN food")).toBe("Jain");
    expect(canonicalDietary("peanut allergy")).toBe("Nut allergy");
    expect(canonicalDietary("non-veg")).toBeNull();
    expect(canonicalDietary("none")).toBeNull();
  });
});

describe("seat allocation", () => {
  const t = (m: number) => new Date(Date.UTC(2026, 11, 1, 10, m));
  it("seats VIPs first, then others by reply time, and waitlists the rest", () => {
    const a = allocateSeats(
      [
        { key: "early", vip: false, partySize: 2, yesAt: t(1), rowOrder: 0 },
        { key: "vipLate", vip: true, partySize: 2, yesAt: t(30), rowOrder: 1 },
        { key: "mid", vip: false, partySize: 2, yesAt: t(5), rowOrder: 2 },
        { key: "late", vip: false, partySize: 1, yesAt: t(20), rowOrder: 3 },
      ],
      5,
    );
    // Strict reply order: "late" replied after "mid", so it can't take a seat "mid" was waiting for.
    expect(a.seated).toEqual(["vipLate", "early"]);
    expect(a.waitlisted).toEqual(["mid", "late"]);
    expect(a.seatsUsed).toBe(4);
  });
  it("never lets a later reply jump the queue, even when a smaller party would fit", () => {
    const a = allocateSeats(
      [
        { key: "first", vip: false, partySize: 1, yesAt: t(1), rowOrder: 0 },
        { key: "couple", vip: false, partySize: 2, yesAt: t(2), rowOrder: 1 },
        { key: "single", vip: false, partySize: 1, yesAt: t(3), rowOrder: 2 },
      ],
      2,
    );
    expect(a.seated).toEqual(["first"]);
    expect(a.waitlisted).toEqual(["couple", "single"]);
  });
  it("never goes over capacity", () => {
    const a = allocateSeats([{ key: "big", vip: true, partySize: 10, yesAt: t(0), rowOrder: 0 }], 4);
    expect(a.seated).toEqual([]);
    expect(a.waitlisted).toEqual(["big"]);
  });
});
