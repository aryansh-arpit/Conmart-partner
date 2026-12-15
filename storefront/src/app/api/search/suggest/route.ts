import { suggestCatalog } from "@/lib/search-suggest";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const url = new URL(request.url);
  const q = url.searchParams.get("q") || "";
  const city = (url.searchParams.get("city") || "lucknow").replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "lucknow";
  return NextResponse.json(suggestCatalog(q, city, { limit: 8, offset: 0 }));
}
