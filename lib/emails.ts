import type { Guest, Run } from "./db/schema";

/** Every email subject starts with the event ID, e.g. "[EV-01] ...". */
export const tag = (eventId: string | null | undefined) => `[${(eventId || "NO-EVENT-ID").trim()}]`;

export function istTime(d: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    day: "numeric",
    month: "short",
  }).format(d) + " IST";
}

const eventLabel = (run: Pick<Run, "eventName" | "eventId">) => run.eventName || run.eventId || "our event";
const hello = (g: Pick<Guest, "name">) => (g.name ? `Hi ${g.name.split(/\s+/)[0]},` : "Hello,");

const HOW_TO_REPLY = `Just reply to this email in your own words and tell us:
1. Are you coming?
2. Are you bringing anyone? If yes, how many people?
3. Any dietary requirements (for you or anyone you bring)? For example vegetarian, Jain, vegan, allergies.`;

const OPT_OUT_LINE = `If you'd rather not hear from us about this event, reply "stop" and we won't email you again.`;

type Mail = { subject: string; text: string };

export function inviteEmail(run: Run, g: Guest): Mail {
  return {
    subject: `${tag(run.eventId)} You're invited: ${eventLabel(run)} - please RSVP`,
    text: `${hello(g)}

Basil & Brass Events would love to have you at ${eventLabel(run)}.

${HOW_TO_REPLY}

Please reply by ${istTime(run.closesAt!)}, when we confirm the final numbers with the venue.

${OPT_OUT_LINE}

Warm regards,
Basil & Brass Events, Pune`,
  };
}

export function reminderEmail(run: Run, g: Guest, n: number): Mail {
  return {
    subject: `${tag(run.eventId)} ${n >= 2 ? "Last reminder" : "Reminder"}: RSVP for ${eventLabel(run)}`,
    text: `${hello(g)}

We haven't heard back from you about ${eventLabel(run)} yet. ${
      n >= 2 ? "This is our last reminder." : ""
    }

${HOW_TO_REPLY}

RSVPs close at ${istTime(run.closesAt!)}. If we don't hear from you by then, we won't be able to hold a seat.

${OPT_OUT_LINE}

Warm regards,
Basil & Brass Events`.replace(/ \n/g, "\n"),
  };
}

export function clarifyEmail(run: Run, g: Guest, theirText: string): Mail {
  const quoted = theirText.trim().slice(0, 400).split("\n").map((l) => `> ${l}`).join("\n");
  return {
    subject: `${tag(run.eventId)} Quick check on your RSVP for ${eventLabel(run)}`,
    text: `${hello(g)}

Thank you for your reply:

${quoted}

We need a firm answer to save you a seat. Could you reply with:
- YES or NO: are you coming?
- If yes, how many people are you bringing (0 if just you)?
- Any dietary requirements?

We can only ask once. If we can't tell by ${istTime(run.closesAt!)}, we'll have to count you as not attending.

Warm regards,
Basil & Brass Events`,
  };
}

export function confirmEmail(run: Run, g: Guest): Mail {
  const extra = g.partySize > 1 ? ` for you and ${g.partySize - 1} guest${g.partySize > 2 ? "s" : ""} (${g.partySize} seats)` : "";
  return {
    subject: `${tag(run.eventId)} You're confirmed for ${eventLabel(run)}`,
    text: `${hello(g)}

Good news: your seat${g.partySize > 1 ? "s are" : " is"} confirmed${extra} at ${eventLabel(run)}.
${g.dietary.length ? `\nWe've noted: ${g.dietary.map((d) => `${d.requirement}${d.count > 1 ? ` x${d.count}` : ""}`).join(", ")}.\n` : ""}
If anything changes, just reply to this email.

See you there,
Basil & Brass Events`,
  };
}

export function waitlistEmail(run: Run, g: Guest): Mail {
  return {
    subject: `${tag(run.eventId)} You're on the waitlist for ${eventLabel(run)}`,
    text: `${hello(g)}

Thank you for saying yes to ${eventLabel(run)}. More people want to come than the venue can hold, so you are ON THE WAITLIST. Your seat is not confirmed yet.

${g.partySize > 1 ? `You asked for ${g.partySize} seats. ` : ""}If a seat opens up, the host will contact you directly. Please don't plan on attending unless you hear from us.

We're sorry we can't confirm you right now.

Warm regards,
Basil & Brass Events`,
  };
}

export function escalationEmail(run: Run, g: Guest, boardUrl: string | null): Mail {
  return {
    subject: `${tag(run.eventId)} ESCALATION [${g.guestId}]`,
    text: `VIP guest ${g.guestId}${g.name ? ` (${g.name}, ${g.email})` : ` (${g.email})`} has not replied, and the RSVP window for ${eventLabel(run)} has closed.

They are NOT counted in the final headcount. This is your call: if you want them there, contact them directly and add their seats yourself.

Emails we sent them: 1 invitation and ${g.remindersSent} reminder${g.remindersSent === 1 ? "" : "s"}.${
      g.undeliverableReason ? `\nNote: their email could not be delivered (${g.undeliverableReason}).` : ""
    }${boardUrl ? `\n\nEvent page: ${boardUrl}` : ""}`,
  };
}

export function fileProblemEmail(eventId: string | undefined, fileName: string | null, errors: string[], warnings: string[]): Mail {
  return {
    subject: `${tag(eventId)} Guest list problem - nothing has been sent to guests`,
    text: `We couldn't start RSVPs for ${eventId || "this event"} because the uploaded guest list${fileName ? ` (${fileName})` : ""} has ${
      errors.length === 1 ? "a problem" : `${errors.length} problems`
    }:

${errors.map((e, i) => `${i + 1}. ${e}`).join("\n")}
${warnings.length ? `\nAlso worth checking:\n${warnings.map((w) => `- ${w}`).join("\n")}\n` : ""}
No emails have gone to any guest. Please fix the file and upload it again.

Basil & Brass headcount assistant`,
  };
}
