/**
 * Black-box test of a running app, the way a grading script would call it.
 *   npm run smoke -- https://your-app.vercel.app          (checks only: nothing is emailed)
 *   npm run smoke -- http://localhost:3000 --start        (also starts one real run with @example.com guests)
 * Exits with code 1 if any check fails.
 */
import { buildWorkbook, sampleEvent, type WbGuest } from "../lib/workbook";

const base = (process.argv[2] || process.env.SMOKE_URL || "http://localhost:3000").replace(/\/+$/, "");
const startRealRun = process.argv.includes("--start");
let failures = 0;

const ok = (name: string, cond: boolean, detail = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${!cond && detail ? `\n      ${detail}` : ""}`);
  if (!cond) failures++;
};

const guests: WbGuest[] = [
  { guest_id: "G001", name: "Smoke One", email: "smoke1@example.com", vip: "Yes" },
  { guest_id: "G002", name: "Smoke Two", email: "smoke2@example.com", vip: "No" },
];

async function upload(buf: Buffer | null, query = "", mode: "multipart" | "raw" | "json" = "multipart") {
  let res: Response;
  if (mode === "raw") {
    res = await fetch(`${base}/api/upload${query}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: buf ? new Uint8Array(buf) : undefined });
  } else if (mode === "json") {
    res = await fetch(`${base}/api/upload${query}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileBase64: buf?.toString("base64"), fileName: "smoke.xlsx" }) });
  } else {
    const fd = new FormData();
    if (buf) fd.append("file", new Blob([new Uint8Array(buf)]), "smoke.xlsx");
    res = await fetch(`${base}/api/upload${query}`, { method: "POST", body: fd });
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown> & { errors?: string[]; status?: string };
  return { code: res.status, body };
}

async function main() {
  console.log(`Smoke test against ${base}\n`);

  const home = await fetch(base);
  const html = await home.text();
  ok("home page loads without a login wall", home.status === 200 && /Basil/i.test(html) && !/vercel\.com\/login|sso/i.test(home.url), `status ${home.status} url ${home.url}`);

  const health = await fetch(`${base}/api/health`);
  const h = (await health.json().catch(() => ({}))) as Record<string, unknown>;
  ok("health endpoint answers", health.status === 200, JSON.stringify(h));
  console.log(`      ${JSON.stringify(h)}`);

  const invalid: [string, Buffer, RegExp][] = [
    ["missing Guests sheet", await buildWorkbook({ guests: null, event: sampleEvent() }), /Guests" sheet is missing/],
    ["missing Event sheet", await buildWorkbook({ guests, event: null }), /Event" sheet is missing/],
    ["empty guest list", await buildWorkbook({ guests: [], event: sampleEvent() }), /guest list is empty/],
    ["guest with no email", await buildWorkbook({ guests: [guests[0], { guest_id: "G002", name: "X" }], event: sampleEvent() }), /G002.*no email/],
    ["no host email", await buildWorkbook({ guests, event: sampleEvent({ host_email: "" }) }), /no host_email/],
    ["not an Excel file", Buffer.from("guest_id,name,email\nG001,A,a@x.com"), /isn't an Excel/],
  ];
  for (const [name, buf, re] of invalid) {
    const r = await upload(buf);
    ok(`rejects: ${name} (422, clear error, nothing sent)`, r.code === 422 && r.body.status === "REJECTED" && (r.body.errors ?? []).some((e) => re.test(e)), JSON.stringify(r.body));
  }

  const none = await upload(null);
  ok("no file -> 400 with a message", none.code === 400 && typeof none.body.message === "string", JSON.stringify(none.body));

  const valid = await buildWorkbook({ guests, event: sampleEvent({ event_id: "EV-SMOKE" }) });
  for (const mode of ["multipart", "raw", "json"] as const) {
    const r = await upload(valid, "?dryRun=1", mode);
    ok(`valid file accepted as ${mode} (check only)`, r.code === 200 && r.body.status === "VALID_DRY_RUN", JSON.stringify(r.body).slice(0, 300));
  }

  if (startRealRun) {
    const r = await upload(valid);
    ok("valid file starts RSVPs", r.code === 200 && r.body.status === "STARTED" && typeof r.body.runId === "string", JSON.stringify(r.body).slice(0, 400));
    if (r.body.runId) {
      const s = await fetch(`${base}/api/runs/${r.body.runId}`);
      const sb = (await s.json()) as { status?: string; guests?: unknown[] };
      ok("event status is readable", s.status === 200 && sb.status === "OPEN" && sb.guests?.length === 2, JSON.stringify(sb).slice(0, 300));
      const page = await fetch(`${base}/events/${r.body.runId}`);
      ok("event page loads", page.status === 200);
    }
  }

  console.log(`\n${failures ? `${failures} check(s) FAILED` : "All checks passed"}`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
