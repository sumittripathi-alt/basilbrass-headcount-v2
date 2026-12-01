-- Basil & Brass headcount schema. Idempotent: safe to run more than once.
-- The app connects server-side only (DATABASE_URL, postgres role), so RLS with no policies
-- denies all access through the public Data API (anon/authenticated).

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


ALTER TABLE runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE guests ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON runs, guests, messages, activity FROM anon, authenticated;
