import { NextResponse } from "next/server";
import { getSqlite } from "@/lib/db";
import { bootstrap } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

export function GET() {
  bootstrap();
  const row = getSqlite().prepare("SELECT COUNT(*) as products FROM products").get() as { products: number };
  return NextResponse.json({ ok: true, service: "conmart-storefront", products: row.products });
}
