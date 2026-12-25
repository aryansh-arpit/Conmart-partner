import { NextResponse } from "next/server";
import { getSqlite } from "@/lib/db";
import { bootstrap, bootProblem } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

export function GET() {
  bootstrap();
  const problem = bootProblem();
  if (problem) return NextResponse.json({ ok: false, error: problem }, { status: 503 });
  const row = getSqlite().prepare("SELECT COUNT(*) as products FROM products").get() as { products: number };
  return NextResponse.json({ ok: true, service: "conmart-storefront", products: row.products });
}
