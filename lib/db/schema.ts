import { pgTable, text, integer, boolean, timestamp, jsonb, serial, uniqueIndex, index } from "drizzle-orm/pg-core";

/** One uploaded guest list = one run. The same event ID can be uploaded more than once. */
export const runs = pgTable(
  "runs",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id"),
    eventName: text("event_name"),
    venueCapacity: integer("venue_capacity"),
    hostEmail: text("host_email"),
    reminderGapMinutes: integer("reminder_gap_minutes"),
    rsvpWindowMinutes: integer("rsvp_window_minutes"),
    /** OPEN while RSVPs are being collected, CLOSED after the final email, REJECTED if the file failed checks. */
    status: text("status").notNull(),
    fileName: text("file_name"),
    errors: jsonb("errors").$type<string[]>().notNull().default([]),
    warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
    startedAt: timestamp("started_at", { withTimezone: true }),
    closesAt: timestamp("closes_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    finalReport: text("final_report"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("runs_status_idx").on(t.status)],
);

export type GuestState =
  | "PENDING" // invited, no usable reply yet
  | "UNCLEAR" // replied unclearly, clarifying email sent
  | "YES" // wants to come (seat not decided until the window closes)
  | "NO" // declined (or still unclear after clarifying)
  | "OPTED_OUT" // asked not to be contacted
  | "UNDELIVERABLE"; // email bounced or the domain can't receive mail

export type FinalStatus = "ATTENDING" | "DECLINED" | "WAITLISTED" | "NO_REPLY";

export type DietaryItem = { requirement: string; count: number };

export const guests = pgTable(
  "guests",
  {
    id: serial("id").primaryKey(),
    runId: text("run_id").notNull(),
    guestId: text("guest_id").notNull(),
    name: text("name"),
    email: text("email").notNull(),
    vip: boolean("vip").notNull().default(false),
    rowOrder: integer("row_order").notNull(),
    /** Random token used in the Reply-To address, so each reply maps to exactly one guest. */
    token: text("token").notNull(),
    state: text("state").$type<GuestState>().notNull().default("PENDING"),
    finalStatus: text("final_status").$type<FinalStatus>(),
    seats: integer("seats").notNull().default(0),
    /** Guest plus the people they bring. */
    partySize: integer("party_size").notNull().default(0),
    dietary: jsonb("dietary").$type<DietaryItem[]>().notNull().default([]),
    remindersSent: integer("reminders_sent").notNull().default(0),
    clarifySentAt: timestamp("clarify_sent_at", { withTimezone: true }),
    firstReplyAt: timestamp("first_reply_at", { withTimezone: true }),
    /** When the guest first said yes. Decides their place in line for seats. */
    yesAt: timestamp("yes_at", { withTimezone: true }),
    lastReplyText: text("last_reply_text"),
    readBy: text("read_by"),
    readConfidence: integer("read_confidence"),
    readReason: text("read_reason"),
    doNotEmail: boolean("do_not_email").notNull().default(false),
    undeliverableReason: text("undeliverable_reason"),
  },
  (t) => [uniqueIndex("guests_token_idx").on(t.token), index("guests_run_idx").on(t.runId), index("guests_email_idx").on(t.email)],
);

export type MessageKind =
  | "invite"
  | "reminder"
  | "clarify"
  | "confirm"
  | "waitlist"
  | "final"
  | "escalation"
  | "file_problem"
  | "reply"
  | "bounce"
  | "complaint";

export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    runId: text("run_id"),
    guestRowId: integer("guest_row_id"),
    direction: text("direction").$type<"out" | "in">().notNull(),
    kind: text("kind").$type<MessageKind>().notNull(),
    toAddr: text("to_addr"),
    fromAddr: text("from_addr"),
    subject: text("subject"),
    body: text("body"),
    /** sent | simulated (no Resend key) | skipped (reserved domain) | failed | received */
    status: text("status").notNull(),
    providerId: text("provider_id"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_run_idx").on(t.runId), uniqueIndex("messages_provider_dir_idx").on(t.providerId, t.direction)],
);

export const activity = pgTable(
  "activity",
  {
    id: serial("id").primaryKey(),
    runId: text("run_id"),
    guestRowId: integer("guest_row_id"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    kind: text("kind").notNull(),
    message: text("message").notNull(),
    data: jsonb("data"),
  },
  (t) => [index("activity_run_idx").on(t.runId)],
);

export type Run = typeof runs.$inferSelect;
export type Guest = typeof guests.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Activity = typeof activity.$inferSelect;

/** Creates the tables if they are missing. Kept in step with the table definitions above. */
export const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS runs (
  id text PRIMARY KEY,
  event_id text,
  event_name text,
  venue_capacity integer,
  host_email text,
  reminder_gap_minutes integer,
  rsvp_window_minutes integer,
  status text NOT NULL,
  file_name text,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_at timestamptz,
  closes_at timestamptz,
  closed_at timestamptz,
  final_report text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS runs_status_idx ON runs (status);

CREATE TABLE IF NOT EXISTS guests (
  id serial PRIMARY KEY,
  run_id text NOT NULL,
  guest_id text NOT NULL,
  name text,
  email text NOT NULL,
  vip boolean NOT NULL DEFAULT false,
  row_order integer NOT NULL,
  token text NOT NULL,
  state text NOT NULL DEFAULT 'PENDING',
  final_status text,
  seats integer NOT NULL DEFAULT 0,
  party_size integer NOT NULL DEFAULT 0,
  dietary jsonb NOT NULL DEFAULT '[]'::jsonb,
  reminders_sent integer NOT NULL DEFAULT 0,
  clarify_sent_at timestamptz,
  first_reply_at timestamptz,
  yes_at timestamptz,
  last_reply_text text,
  read_by text,
  read_confidence integer,
  read_reason text,
  do_not_email boolean NOT NULL DEFAULT false,
  undeliverable_reason text
);
CREATE UNIQUE INDEX IF NOT EXISTS guests_token_idx ON guests (token);
CREATE INDEX IF NOT EXISTS guests_run_idx ON guests (run_id);
CREATE INDEX IF NOT EXISTS guests_email_idx ON guests (email);

CREATE TABLE IF NOT EXISTS messages (
  id serial PRIMARY KEY,
  run_id text,
  guest_row_id integer,
  direction text NOT NULL,
  kind text NOT NULL,
  to_addr text,
  from_addr text,
  subject text,
  body text,
  status text NOT NULL,
  provider_id text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_run_idx ON messages (run_id);
CREATE UNIQUE INDEX IF NOT EXISTS messages_provider_dir_idx ON messages (provider_id, direction);

CREATE TABLE IF NOT EXISTS activity (
  id serial PRIMARY KEY,
  run_id text,
  guest_row_id integer,
  at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL,
  message text NOT NULL,
  data jsonb
);
CREATE INDEX IF NOT EXISTS activity_run_idx ON activity (run_id);
`;
