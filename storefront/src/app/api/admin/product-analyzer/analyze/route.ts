import { NextResponse } from "next/server";
import { bootstrap } from "@/lib/bootstrap";
import { loadProductById, type AnalyzerInput } from "@/lib/catalog/product-analyzer";
import { isStaff, rejectCrossSite, requireAnalyzerStaff } from "@/lib/catalog/product-analyzer-auth";
import { analyzeProductBatch, analyzeProductLive } from "@/lib/catalog/product-analyzer-gemini";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type AnalyzeBody = {
  productId?: number;
  productIds?: number[];
  name?: string;
  brand?: string;
  description?: string;
  category?: string;
};

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const user = await requireAnalyzerStaff("products.read");
  if (!isStaff(user)) return user;
  bootstrap();
  let body: AnalyzeBody = {};
  try {
    body = (await request.json()) as AnalyzeBody;
  } catch {
    return NextResponse.json({ error: "Send a JSON body." }, { status: 400 });
  }
  const ids = [...(body.productIds || []), body.productId || 0].filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length > 1) {
    const inputs: AnalyzerInput[] = [];
    for (const id of ids.slice(0, 10)) {
      const product = loadProductById(id);
      if (product) inputs.push(product);
    }
    const results = await analyzeProductBatch(inputs);
    return NextResponse.json({ results, researchMode: results[0]?.researchMode || "rules_fallback" });
  }
  if (ids.length === 1) {
    const product = loadProductById(ids[0]);
    if (!product) return NextResponse.json({ error: "Product not found." }, { status: 404 });
    const result = await analyzeProductLive(product);
    return NextResponse.json({ result, researchMode: result.researchMode });
  }
  const name = (body.name || "").trim();
  if (!name) return NextResponse.json({ error: "Choose a product or type a product name." }, { status: 400 });
  const result = await analyzeProductLive({
    name,
    brand: body.brand || "",
    description: body.description || "",
    summary: body.description || "",
    category: body.category || "",
    categoryName: body.category || "",
  });
  return NextResponse.json({ result, researchMode: result.researchMode });
}
