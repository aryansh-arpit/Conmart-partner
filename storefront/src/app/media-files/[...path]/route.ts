import fs from "node:fs";
import { NextResponse } from "next/server";
import { resolveUpload } from "@/lib/media";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  if (path[0] === "pod") return new NextResponse("Not found", { status: 404 });
  const file = resolveUpload(path);
  if (!file) return new NextResponse("Not found", { status: 404 });
  const body = fs.readFileSync(file.file);
  return new NextResponse(body, {
    headers: { "content-type": file.contentType, "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" },
  });
}
