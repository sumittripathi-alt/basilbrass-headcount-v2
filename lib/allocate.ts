/**
 * Who gets a seat when the window closes.
 * - A guest and the people they bring are seated together (one party).
 * - VIPs first, then everyone else, each in the order they said yes.
 * - Parties are taken strictly in that order. Once a party doesn't fit, it and everyone behind it
 *   are waitlisted, so nobody who replied later can take a seat ahead of someone who replied earlier.
 */
export type Candidate = { key: string; vip: boolean; partySize: number; yesAt: Date; rowOrder: number };
export type Allocation = { seated: string[]; waitlisted: string[]; seatsUsed: number };

export function orderForSeats(cands: Candidate[]): Candidate[] {
  return [...cands].sort(
    (a, b) => Number(b.vip) - Number(a.vip) || a.yesAt.getTime() - b.yesAt.getTime() || a.rowOrder - b.rowOrder,
  );
}

export function allocateSeats(cands: Candidate[], capacity: number): Allocation {
  const seated: string[] = [];
  const waitlisted: string[] = [];
  let left = Math.max(0, capacity);
  let full = false;
  for (const c of orderForSeats(cands)) {
    const size = Math.max(1, c.partySize);
    if (!full && size <= left) {
      seated.push(c.key);
      left -= size;
    } else {
      full = true;
      waitlisted.push(c.key);
    }
  }
  return { seated, waitlisted, seatsUsed: Math.max(0, capacity) - left };
}
