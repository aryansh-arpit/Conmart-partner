import { NextResponse } from "next/server";
import { bootstrap } from "@/lib/bootstrap";
import { applyAnalyzerProposals, proposalFromAnalysis, type ApplyProposal } from "@/lib/catalog/product-analyzer-actions";
import { isStaff, rejectCrossSite, requireAnalyzerStaff } from "@/lib/catalog/product-analyzer-auth";
import { analyzeProductRules, loadAnalyzerCatalog, loadProductById } from "@/lib/catalog/product-analyzer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type ApplyBody = {
  proposal?: ApplyProposal;
  proposals?: ApplyProposal[];
  productId?: number;
  approveAllHighConfidence?: boolean;
  productIds?: number[];
};

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const user = await requireAnalyzerStaff("cities.manage");
  if (!isStaff(user)) return user;
  bootstrap();
  let body: ApplyBody = {};
  try {
    body = (await request.json()) as ApplyBody;
  } catch {
    return NextResponse.json({ error: "Send a JSON body." }, { status: 400 });
  }
  let proposals = body.proposals || (body.proposal ? [body.proposal] : []);
  if (!proposals.length && body.productId) {
    const product = loadProductById(body.productId);
    if (!product) return NextResponse.json({ error: "Product not found." }, { status: 404 });
    const analysis = analyzeProductRules(product, loadAnalyzerCatalog());
    const proposal = proposalFromAnalysis(analysis);
    if (proposal) proposals = [proposal];
  }
  try {
    const result = await applyAnalyzerProposals({
      staffId: user.id,
      proposals,
      approveAllHighConfidence: Boolean(body.approveAllHighConfidence),
      productIds: body.productIds,
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not apply the proposal.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
