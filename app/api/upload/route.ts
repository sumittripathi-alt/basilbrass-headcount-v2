import { handleUpload, json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Upload a guest list (.xlsx). See lib/http.ts for the accepted formats. */
export const POST = handleUpload;

export function GET() {
  return json({
    ok: true,
    usage:
      'POST the guest list (.xlsx, Basil & Brass template) to this URL as multipart form data (field "file"), as the raw request body, or as JSON {"fileBase64": "..."}. Add ?dryRun=1 to check the file without sending anything.',
    responses: {
      200: "STARTED (or VALID_DRY_RUN): invitations are out; the final headcount is emailed to the host when the RSVP window closes",
      422: "REJECTED (or INVALID_DRY_RUN): the file has problems, listed in errors[]; nothing was sent to guests",
      400: "NO_FILE",
    },
  });
}

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "*" },
  });
}
