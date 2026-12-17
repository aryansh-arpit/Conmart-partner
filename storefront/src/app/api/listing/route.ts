import { NextResponse } from "next/server";
import { listingFromSearchParams } from "@/lib/listing-api";
import { shopContext } from "@/lib/shop-context";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const shop = await shopContext();
  const cart = Object.fromEntries(shop.lines.map((line) => [line.variantId, { qty: line.qty, itemId: line.itemId }]));
  const result = listingFromSearchParams(new URL(request.url).searchParams, shop.cityId, cart);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: { "cache-control": "private, no-store" },
  });
}
