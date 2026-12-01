import { handleUpload, json } from "@/lib/http";

// Same as /api/upload, for scripts that expect a REST-style "create event" endpoint.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const POST = handleUpload;

export function GET() {
  return json({ ok: true, usage: "POST the guest list (.xlsx) here or to /api/upload. GET /api/upload for details." });
}
