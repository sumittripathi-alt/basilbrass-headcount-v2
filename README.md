# Basil & Brass Headcount

An event host uploads one guest list. The app emails every guest, chases the ones who don't reply, reads answers written in their own words ("will bring my wife, she's Jain"), keeps to the venue's capacity, and sends the host one **Final headcount** email with a dietary summary when the RSVP window closes. Nobody on the team chases a single guest.

MESA Term 2 mid-term build: *Getting the Headcount Right at Basil & Brass*.

> **v2** builds on [asmijain-creator/basilbrass-headcount](https://github.com/asmijain-creator/basilbrass-headcount) (used with permission). What changed:
>
> - **Seating follows the brief strictly**: VIPs first, then reply order, no queue-jumping by smaller parties (was: a later party could take seats an earlier one was waiting for).
> - **Redesigned host UI**: RSVP-window timeline (invites, reminders, close), capacity bar split VIP / others, guest table with filters and search, dietary summary bars, copy-the-report button.
> - **Host extras**: CSV export of the final headcount (`/api/runs/<id>/csv`), recent-events list on the home page, downloadable 6-minute demo file.
> - **Guardrails (v2.1):** more than 4 plus-ones is confirmed by the clarifying email before seats are held; a hard cap of 5 emails per guest (the most the rules allow); live uploads capped per hour (`UPLOAD_HOURLY_LIMIT`, default 20; check-only is never limited); a warning when the same event already has RSVPs open; the guest's name is no longer sent to the AI.
> - **Host extras (v2.1):** waitlisted and still-unclear VIPs are flagged in the final email (below the required lines); allergies get their own section in the caterer pack; phone/WhatsApp RSVPs can be recorded by the host and go through the same rules.
> - **UI (v2.1):** sidebar layout, KPI cards, RSVP status ring, dietary bars, inbox-style email log, check-then-start upload, guided demo, subtle motion (off when the OS asks for reduced motion).
> - Tests: 61 (was 52).

**Live app:** https://basilbrass-headcount-v2.vercel.app · **Health check:** https://basilbrass-headcount-v2.vercel.app/api/health · **Code:** https://github.com/sumittripathi-alt/basilbrass-headcount-v2 (Vercel deploys every push to `main`)

### For graders: test it in one minute

1. Open the live app, drop in a guest list in the template format (or download the template from the page), tick **Check the file only** to preview, then **Start RSVPs**.
2. Or by script: `curl -F file=@guests.xlsx https://basilbrass-headcount-v2.vercel.app/api/upload` (add `?dryRun=1` to check without sending). `200` = started, `422` = file rejected with `errors[]`, `400` = no file.
3. Guests get the invite by email; replying in your own words ("yes, +1, she's Jain") is all they need to do. The host gets `[EV-01] Final headcount` when the window closes, and `[EV-01] ESCALATION [G00X]` for each VIP who never replied.
4. Follow everything live on the event page linked in the response (`boardUrl`).
5. No time? **Guided demo** (`/demo`, in the sidebar): one click starts a sample 8-guest dinner, you send pre-written replies (Hinglish, "maybe", "40 friends", opt-out, allergy, a silent VIP) and close the window to see the Final headcount. Sample guests use reserved test addresses, so nothing is emailed to them.

```
Host ─ upload .xlsx ─► /api/upload ─► check the file ──✗──► host told what's wrong (no guest emailed)
                                          │✓
                                          ▼
                              Postgres (runs, guests, emails, activity)
                                          │
                    invitations (Resend) ─┤◄─ QStash timers ─► /api/tick: reminders 1 and 2, window close
                                          │
Guest replies ─► Resend Inbound ─► /api/webhooks/resend ─► keyword opt-out check ─► Gemini reads the reply
                                          │                                        (keyword rules if Gemini is down)
                                          ▼
                         window closes: seats (VIPs first, then reply order) ─► waitlist / confirmations
                                          ├─► host: [EV-01] ESCALATION [G004]  (VIP with no reply)
                                          └─► host: [EV-01] Final headcount    (+ caterer pack PDF)
```

## The rules it follows

| Brief | How the app does it |
|---|---|
| Every guest emailed once at the start | One invitation per guest at upload, asking: coming? bringing anyone? dietary needs? |
| Reminders after the event's gap, no more than two | Reminder 1 at `gap`, reminder 2 at `2 × gap`, only to guests with no reply, only before the window closes |
| Declined or "leave me alone" → never emailed again | Marked do-not-email at once. Opt-out is detected by keyword rules first (English, Hindi, Hinglish) and never depends on the AI |
| "Maybe" / unclear → one clarifying email, then not attending | One clarifying email. Still unclear after it, or no answer by close → `DECLINED \| 0` |
| Plus-ones take seats; never over capacity | Seats = guest + people they bring. A party is seated together or waitlisted together |
| VIPs first, then **strictly** in reply order | Once a party doesn't fit, it and everyone who replied after it are waitlisted. A later, smaller party never jumps ahead of an earlier one |
| VIPs first, then reply order; others told clearly they're waitlisted | Seats are only decided at close, so nobody is confirmed and then bumped. Waitlisted guests get an email that says ON THE WAITLIST |
| VIP with no reply → not counted, host told straight away | Separate email `[EV-01] ESCALATION [G004]`, sent before the final headcount |
| Final headcount email in the brief's format | Subject `[EV-01] Final headcount`; one `G001 \| ATTENDING \| 2` line per guest, then the total and dietary counts |
| Every subject starts with the event ID | All emails, including the "file problem" email to the host |
| Bad file → host told clearly, nothing to guests | Missing sheet or columns, empty list, guest with no or invalid email, no host email, duplicate IDs or emails, bad numbers, wrong file type. Each error names the row |
| Never contacts the caterer | Correct. The host gets a caterer-pack PDF to forward if they choose |

`G001 | ATTENDING | 2` means guest G001 has **2 seats** (themselves + 1). Declined, waitlisted and no-reply guests show 0.

### Example final email

```
G001 | ATTENDING | 1
G002 | DECLINED | 0
G003 | ATTENDING | 2
G004 | NO_REPLY | 0
G005 | WAITLISTED | 0

Total headcount: 3

Dietary requirements:
Vegetarian: 1
No dietary requirement: 2

---
Event: EV-01 - Annual Client Dinner
...
```

## Beyond the brief

- **Guided demo** (`/demo`): a scripted sample event that walks through every rule in about two minutes, closable early. Only events started from the demo can be closed early (`POST /api/demo/close`).

- **Live event page** (`/events/<id>`): every guest's status, how each reply was read (and by what: Gemini or keyword rules, with confidence), every email in and out, and a countdown.
- **Check-only upload** (`?dryRun=1` or the checkbox): validates the file and previews the invitation without sending anything.
- **Caterer pack PDF** attached to the final email: headcount, dietary table and confirmed guests.
- **Deliverability check**: reserved test domains (`example.com`, `.test`) and domains with no mail server are never emailed. This protects the sending account from bounces. Those guests show as NO_REPLY and are listed for the host.
- **Bounces and spam complaints** come back through the webhook. A bounce stops reminders; a complaint counts as opt-out.
- **Out-of-office auto-replies are ignored**, so they don't use up a guest's one clarification.
- **Hinglish**: "haan aaunga, biwi ke saath" and "nahi aa paunga" are understood.
- **Self-healing**: if the final email fails to send, it is retried on the next check, up to 3 attempts.

## For scripts / automated testing

| Call | What it does |
|---|---|
| `POST /api/upload` (or `/api/events`) | The guest list as multipart field `file` (any field name works), as the raw request body, or as JSON `{"fileBase64": "..."}`. Add `?dryRun=1` to check only. |
| → `200` | `{"ok": true, "status": "STARTED", "runId", "eventId", "closesAt", "reminderTimes", "boardUrl", ...}` |
| → `422` | `{"ok": false, "status": "REJECTED", "errors": ["Guest G002 (row 3) has no email address."], ...}`. Nothing was sent to guests. |
| → `400` | No file in the request |
| `GET /api/runs/<runId>/csv` | Final headcount as CSV (after close) |
| `GET /api/runs/<runId>` | Status, every guest's state and final status, headcount, dietary summary, final report text |
| `GET /api/health` | Which services are connected |

## Component map

Stages run left to right; each actor has one row. Checks and filters (Processing) are kept apart from the step that creates output (AI).

| Actor (role) | Trigger | Input | Context | Processing | AI | Output |
|---|---|---|---|---|---|---|
| **Host** (event owner) | Uploads the guest list | Excel: Guests + Event sheets | | | | **Human review gate:** reads the Final headcount and decides what to forward to the caterer |
| **Upload checker** (`lib/roster.ts`) | | Reads the file | | Missing sheet / empty list / no email / no host / bad numbers → reject, host told, no guest emailed | | `422` with errors, or the run starts |
| **Scheduler** (QStash + `/api/tick`) | Timers at reminder gap and window close | | Event settings: gap, window | Sends reminders (max 2) only to guests with no reply | | Calls close at window end |
| **Guest** (invitee) | Replies by email in own words | Free-text reply | | | | |
| **Inbound + filters** (Resend webhook, `lib/mail/webhook.ts`) | | Reply arrives | Reply-To token → exactly one guest | Signature check, auto-reply / bounce filter, opt-out keyword check (never left to the AI) | | |
| **Gemini** (reply reader, `lib/ai/read-reply.ts`) | | | Event name; prompt with dietary labels and rules. No name or email sent | | Reads intent, plus-ones, dietary needs; answer checked against a strict schema. Keyword rules take over if it fails | Structured reading |
| **RSVP engine** (`lib/engine.ts`) | | | Guest state, VIP flag, reply time | Unclear → 1 clarifying email; >4 plus-ones → confirm; seats: VIPs first, then strict reply order; email cap 5/guest | | Confirm / waitlist emails to guests; `[EV] Final headcount` and `[EV] ESCALATION [G00X]` to the host; caterer PDF + CSV |

## Known limits

- **Email volume:** sending uses a personal Gmail account, which Google limits to about 500 emails a day. That covers testing and a few events; for 15 events a month (up to ~360 emails per 120-guest event) the agency should switch to Resend with its own domain (`EMAIL_PROVIDER=resend`), already supported.
- **Replies go through the Reply-To address.** A guest who types a new email to the sender address instead of replying is only caught if that Gmail inbox forwards to the Resend address (see Deploy, step 4).
- **The AI can be wrong.** Low-confidence readings are flagged to the host in the final email, and the host can record a phone/WhatsApp RSVP on the event page; it goes through the same rules.
- **No login.** Anyone with the link can upload, by design for testing; live uploads are capped per hour (`UPLOAD_HOURLY_LIMIT`).

## Stack

| Layer | Tool | Why |
|---|---|---|
| App | Next.js 16 (App Router), React 19, TypeScript, Tailwind 4 | Upload page, event page and every endpoint in one deploy |
| Hosting | Vercel, Mumbai region (`bom1`), deploys from GitHub `main` | The live link always runs the code in this repo |
| Database | Postgres on Supabase via Drizzle ORM | Every guest, email and decision is kept, so the host can see why a number is what it is |
| Local / tests | PGlite | Postgres inside Node, so tests and local runs need no setup |
| Email out | Gmail (SMTP + App Password) via nodemailer; Resend also supported | No domain needed to email any guest's real address. Set `EMAIL_PROVIDER=resend` once a domain is verified |
| Email in | Resend Inbound on the account's free `<id>.resend.app` address, delivered by webhook | Each guest's Reply-To is unique (`rsvp-<token>@<id>.resend.app`), so every reply maps to exactly one guest. The Gmail inbox auto-forwards there too, so replies sent to the Gmail address (and bounce notices) are caught, matched by sender |
| Reading replies | Gemini Flash via OpenRouter (pinned to Google's servers) or `@google/genai`, answers checked with zod | Free-text RSVPs; keyword rules take over if the AI is missing or fails. Only the reply text is sent, no name or email |
| Timers | Upstash QStash | Calls `/api/tick` at the exact reminder and close times. A daily Vercel cron and the event page are backups |
| Excel / PDF | ExcelJS, pdf-lib | |
| Tests | Vitest (61 tests) + `scripts/smoke.ts` | Unit tests and full runs with a fake clock, plus a black-box test against the live URL |

## Run it locally

```bash
npm install
npm run dev          # http://localhost:3000. Without keys: built-in database, emails simulated, keyword reader
npm test             # 61 tests
npm run samples      # writes example good and bad files to samples/
npm run smoke -- http://localhost:3000 --start
```

Copy `.env.example` to `.env` to connect real services. Every key is optional locally; the app tells you which mode it's in at `/api/health`.

## Deploy

1. Push to GitHub and import the repo in Vercel (region `bom1` is set in `vercel.json`).
2. In Vercel → Settings → Environment Variables, add the values from `.env.example`: `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `EMAIL_FROM`, `RESEND_API_KEY`, `INBOUND_DOMAIN` (your `<id>.resend.app`), `RESEND_WEBHOOK_SECRET`, `DATABASE_URL`, `GEMINI_API_KEY`, `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`, `CRON_SECRET`.
3. In Resend → Webhooks, add `https://<your-app>/api/webhooks/resend` for `email.received` (plus `email.bounced` and `email.complained` if Resend sends).
4. In the Gmail account → Settings → Forwarding, forward all mail to any address at your `<id>.resend.app` (Google's confirmation code shows up in Resend → Emails → Receiving).
5. Check `https://<your-app>/api/health`, then run `npm run smoke -- https://<your-app>`.

## Files

| Path | What it does |
|---|---|
| `lib/roster.ts` | Reads and checks the Excel file |
| `lib/engine.ts` | The RSVP rules: start, replies, reminders, close, emails |
| `lib/allocate.ts` | Seats: VIPs first, then reply order, parties kept together |
| `lib/report.ts` | The final headcount text |
| `lib/ai/read-reply.ts` | Gemini reader with zod checks and fallback |
| `lib/ai/rules.ts` | Keyword reader and opt-out detection |
| `lib/emails.ts` | Every email's wording |
| `lib/mail/` | Resend sending, webhook signature check, auto-reply detection |
| `lib/scheduler.ts` | QStash timers |
| `lib/pdf.ts` | Caterer pack |
| `app/` | Upload page, event page, API routes |
| `tests/` | Vitest tests |
| `scripts/` | Sample files, smoke test, key check, reply-reader evaluation |
