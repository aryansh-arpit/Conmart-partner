import fs from "node:fs";
import { NextResponse } from "next/server";
import { photoFile } from "@/lib/ops/photos";
import { currentOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function GET(_request: Request, context: { params: Promise<{ name: string }> }) {
  const user = await currentOps();
  if (!user) return NextResponse.json({ ok: false, error: "auth" }, { status: 401 });
  const { name } = await context.params;
  const file = photoFile(name);
  if (!file) return NextResponse.json({ ok: false, error: "missing" }, { status: 404 });
  const ext = name.split(".").pop() || "";
  const body = fs.readFileSync(/*turbopackIgnore: true*/ file);
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": TYPES[ext] || "application/octet-stream",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
