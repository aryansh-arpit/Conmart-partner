import { NextResponse } from "next/server";
import { bootstrap } from "@/lib/bootstrap";
import { createMissingVariantDrafts } from "@/lib/catalog/product-analyzer-actions";
import { isStaff, rejectCrossSite, requireAnalyzerStaff } from "@/lib/catalog/product-analyzer-auth";
import type { MissingMarketVariant } from "@/lib/catalog/product-analyzer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type DraftBody = {
  productId?: number;
  variants?: MissingMarketVariant[];
};

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const user = await requireAnalyzerStaff("cities.manage");
  if (!isStaff(user)) return user;
  bootstrap();
  let body: DraftBody = {};
  try {
    body = (await request.json()) as DraftBody;
  } catch {
    return NextResponse.json({ error: "Send a JSON body." }, { status: 400 });
  }
  const productId = Number(body.productId || 0);
  if (!productId) return NextResponse.json({ error: "Choose a product." }, { status: 400 });
  try {
    const result = await createMissingVariantDrafts({ staffId: user.id, productId, variants: body.variants });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create drafts.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
