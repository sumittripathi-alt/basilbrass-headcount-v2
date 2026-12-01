import { describe, expect, it } from "vitest";
import { buildCsv } from "@/lib/report";
import type { Guest } from "@/lib/db/schema";

const g = (p: Partial<Guest>): Guest => ({ guestId: "G000", name: null, email: "a@b.co", vip: false, rowOrder: 0, finalStatus: null, seats: 0, dietary: [], ...p }) as Guest;

describe("CSV export", () => {
  it("has one row per guest in upload order, with seats only for attending guests", () => {
    const csv = buildCsv([
      g({ guestId: "G002", rowOrder: 1, name: 'Ravi "R" Rao, Jr', finalStatus: "WAITLISTED", seats: 0, dietary: [{ requirement: "Vegan", count: 1 }] }),
      g({ guestId: "G001", rowOrder: 0, name: "Neha", vip: true, finalStatus: "ATTENDING", seats: 2, dietary: [{ requirement: "Jain", count: 1 }] }),
      g({ guestId: "G003", rowOrder: 2 }),
    ]);
    expect(csv.trim().split("\n")).toEqual([
      "guest_id,name,email,vip,status,seats,dietary",
      "G001,Neha,a@b.co,Yes,ATTENDING,2,Jain x1",
      'G002,"Ravi ""R"" Rao, Jr",a@b.co,No,WAITLISTED,0,',
      "G003,,a@b.co,No,NO_REPLY,0,",
    ]);
  });
});
