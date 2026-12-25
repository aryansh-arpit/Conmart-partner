import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const cache = new Map<string, { body: Uint8Array; type: string }>();
const MAX_ITEMS = 80;

function placeholder() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#f3f5f8"/><text x="32" y="36" text-anchor="middle" font-size="18" fill="#10233f">C</text></svg>`;
  return new NextResponse(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=300" } });
}

export async function GET(request: Request) {
  const src = new URL(request.url).searchParams.get("src") || "";
  let target: URL;
  try {
    target = new URL(src);
  } catch {
    return placeholder();
  }
  if (target.protocol !== "https:" || target.hostname !== "cdn-upload.hyperzod.app" || target.pathname.includes("..")) {
    return placeholder();
  }
  const width = Math.min(1200, Math.max(64, Number(new URL(request.url).searchParams.get("w") || 640) || 640));
  const key = `${target.toString()}|${width}`;
  const hit = cache.get(key);
  if (hit) {
    return new NextResponse(Buffer.from(hit.body), { headers: { "content-type": hit.type, "cache-control": "public, max-age=86400" } });
  }
  try {
    const response = await fetch(target, { signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!response.ok) return placeholder();
    const input = Buffer.from(await response.arrayBuffer());
    let body = new Uint8Array(input);
    let type = response.headers.get("content-type") || "image/jpeg";
    try {
      const sharp = (await import("sharp")).default;
      body = new Uint8Array(await sharp(input).resize({ width, withoutEnlargement: true }).webp({ quality: 70 }).toBuffer());
      type = "image/webp";
    } catch {
      // sharp is optional; the original bytes still avoid a browser dependency on the CDN
    }
    cache.set(key, { body, type });
    if (cache.size > MAX_ITEMS) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
    return new NextResponse(Buffer.from(body), { headers: { "content-type": type, "cache-control": "public, max-age=86400" } });
  } catch {
    return placeholder();
  }
}
