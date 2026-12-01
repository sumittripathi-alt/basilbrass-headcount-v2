import { NextResponse } from "next/server";
import { startRun, type UploadResult } from "./engine";

export const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });

const truthy = (v: string | null | undefined) => !!v && /^(1|true|yes|on)$/i.test(v.trim());

/**
 * Accepts the guest list in every way a person or a test script might send it:
 * - multipart/form-data with the file in any field (the upload page uses "file")
 * - the raw .xlsx bytes as the request body
 * - JSON: { "fileBase64": "...", "fileName": "x.xlsx", "dryRun": false }
 */
export async function handleUpload(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url);
    let dryRun = truthy(url.searchParams.get("dryRun")) || truthy(url.searchParams.get("dry_run")) || truthy(url.searchParams.get("check"));
    const type = (req.headers.get("content-type") ?? "").toLowerCase();
    let bytes: Uint8Array | null = null;
    let fileName: string | null = url.searchParams.get("fileName");

    if (type.includes("multipart/form-data")) {
      const form = await req.formData();
      for (const [key, value] of form.entries()) {
        if (typeof value === "string") {
          if (/^dry_?run$|^check$/i.test(key)) dryRun = dryRun || truthy(value);
          continue;
        }
        if (!bytes && value.size >= 0) {
          bytes = new Uint8Array(await value.arrayBuffer());
          fileName = value.name || fileName;
        }
      }
    } else if (type.includes("application/json")) {
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      const b64 = (body?.fileBase64 ?? body?.file ?? body?.data) as string | undefined;
      if (typeof b64 === "string" && b64.length) bytes = new Uint8Array(Buffer.from(b64.replace(/^data:[^,]*,/, ""), "base64"));
      if (typeof body?.fileName === "string") fileName = body.fileName;
      if (body?.dryRun === true || truthy(String(body?.dryRun ?? ""))) dryRun = true;
    } else {
      const buf = new Uint8Array(await req.arrayBuffer());
      if (buf.byteLength) bytes = buf;
    }

    if (!bytes) {
      return json(
        {
          ok: false,
          status: "NO_FILE",
          message: "No file received. Upload the guest list (.xlsx) as multipart form data (field \"file\"), as the raw request body, or as JSON {\"fileBase64\": \"...\"}.",
          errors: ["No file was uploaded."],
          warnings: [],
        },
        400,
      );
    }
    if (bytes.byteLength > 10 * 1024 * 1024) {
      return json({ ok: false, status: "REJECTED", message: "The file is larger than 10 MB.", errors: ["The file is larger than 10 MB."], warnings: [] }, 413);
    }

    const result: UploadResult = await startRun({ bytes, fileName, dryRun });
    return json(result, result.ok ? 200 : result.status === "RATE_LIMITED" ? 429 : 422);
  } catch (err) {
    console.error("upload failed", err);
    return json(
      {
        ok: false,
        status: "ERROR",
        message: "Something went wrong on our side while processing the file. Nothing was sent to guests. Please try again.",
        errors: [(err as Error).message?.slice(0, 300) ?? "unknown error"],
        warnings: [],
      },
      500,
    );
  }
}
