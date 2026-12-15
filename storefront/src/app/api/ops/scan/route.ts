import { NextResponse } from "next/server";
import { lookupBarcode } from "@/lib/ops/catalog";
import { opsCan } from "@/lib/ops/roles";
import { currentOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await currentOps();
  if (!user) return NextResponse.json({ ok: false, error: "auth" }, { status: 401 });
  if (!opsCan(user.role, "lookup")) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  const code = new URL(request.url).searchParams.get("code") || "";
  const hit = lookupBarcode(code);
  if (!hit.ok) return NextResponse.json({ ok: false, error: "scan" }, { status: 404 });
  return NextResponse.json({ ok: true, productId: hit.productId, variantId: hit.variantId, name: hit.name, sku: hit.sku });
}
