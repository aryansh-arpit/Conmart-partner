import { readSuggestQuery, runSuggestQuery } from "@/lib/suggest-api";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const query = readSuggestQuery(new URL(request.url));
  const found = runSuggestQuery(query);
  return NextResponse.json({
    categories: found.categories,
    products: found.products,
    total: found.total,
    expandedTerms: found.expandedTerms,
    cleanedQuery: found.cleanedQuery,
    limit: query.limit,
    category: found.category,
  });
}
