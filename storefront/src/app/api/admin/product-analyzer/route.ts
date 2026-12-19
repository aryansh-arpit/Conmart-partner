import { NextResponse } from "next/server";
import { bootstrap } from "@/lib/bootstrap";
import { analysisToCsv, scanCatalog, searchAnalyzerProducts } from "@/lib/catalog/product-analyzer";
import { isStaff, rejectCrossSite, requireAnalyzerStaff } from "@/lib/catalog/product-analyzer-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function parseIds(raw: string | null): number[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((id) => Number.isInteger(id) && id > 0);
}

export async function GET(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const user = await requireAnalyzerStaff("products.read");
  if (!isStaff(user)) return user;
  bootstrap();
  const url = new URL(request.url);
  if (url.searchParams.get("picker") === "1") {
    return NextResponse.json({ products: searchAnalyzerProducts(url.searchParams.get("q") || "", Number(url.searchParams.get("limit") || 20) || 20) });
  }
  const query = {
    verdict: url.searchParams.get("verdict") || "",
    categoryId: Number(url.searchParams.get("categoryId") || 0) || 0,
    confidence: url.searchParams.get("confidence") || "",
    q: url.searchParams.get("q") || "",
    limit: Number(url.searchParams.get("limit") || 50) || 50,
    offset: Number(url.searchParams.get("offset") || 0) || 0,
    productIds: parseIds(url.searchParams.get("imported") || url.searchParams.get("ids")),
  };
  if (url.searchParams.get("format") === "csv") {
    const rows = [];
    let offset = 0;
    let total = Infinity;
    while (offset < total) {
      const page = scanCatalog({ ...query, limit: 200, offset });
      total = page.total;
      rows.push(...page.rows);
      offset += 200;
      if (!page.rows.length) break;
    }
    return new NextResponse(analysisToCsv(rows), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=product-analyzer.csv" },
    });
  }
  return NextResponse.json(scanCatalog(query), { headers: { "cache-control": "private, no-store" } });
}
