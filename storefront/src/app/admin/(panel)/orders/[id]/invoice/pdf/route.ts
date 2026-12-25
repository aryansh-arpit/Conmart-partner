import { NextResponse } from "next/server";
import { invoicePdfLines, loadInvoice, textPdf } from "@/lib/admin-phase1";
import { currentStaff } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { assertOrderScope } from "@/lib/order-scope";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await currentStaff();
  if (!user || !can(user.role, "orders.read")) return new NextResponse("Login required", { status: 401 });
  const { id } = await context.params;
  const loaded = loadInvoice(Number(id));
  if (!loaded) return new NextResponse("Not found", { status: 404 });
  if (!assertOrderScope(user, { id: loaded.order.id, storeId: loaded.order.storeId }).ok) return new NextResponse("Not found", { status: 404 });
  const slip = new URL(request.url).searchParams.get("slip") === "1";
  const pdf = textPdf(invoicePdfLines(loaded, slip));
  const name = slip ? `${loaded.order.number}-packing-slip.pdf` : `${loaded.order.invoiceNumber || loaded.order.number}-invoice.pdf`;
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${name}"`,
    },
  });
}
