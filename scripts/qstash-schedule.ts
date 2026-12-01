/**
 * npm run qstash-schedule -- https://your-app.vercel.app
 * One-time: a QStash schedule that calls /api/tick every 5 minutes as a catch-all
 * (the exact reminder and close timers are set per event automatically).
 * Run it again any time; it replaces the old schedule.
 */
import { Client } from "@upstash/qstash";

async function main() {
  const base = (process.argv[2] || process.env.APP_URL || "").replace(/\/+$/, "");
  if (!/^https:\/\//.test(base)) throw new Error("Pass the live https URL, e.g. npm run qstash-schedule -- https://basilbrass-headcount.vercel.app");
  if (!process.env.QSTASH_TOKEN) throw new Error("QSTASH_TOKEN is missing from .env");
  const client = new Client({ token: process.env.QSTASH_TOKEN, ...(process.env.QSTASH_URL ? { baseUrl: process.env.QSTASH_URL } : {}) });
  const { scheduleId } = await client.schedules.create({
    scheduleId: "basilbrass-catch-all",
    destination: `${base}/api/tick`,
    cron: "*/5 * * * *",
    body: JSON.stringify({ source: "catch-all" }),
    headers: { "Content-Type": "application/json" },
    retries: 2,
  });
  console.log(`Schedule ${scheduleId}: ${base}/api/tick every 5 minutes`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
