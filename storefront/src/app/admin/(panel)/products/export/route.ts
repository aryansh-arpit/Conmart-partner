import { NextResponse } from "next/server";
import { PHASE1_EXPORT_COLUMNS, catalogExportRows } from "@/lib/admin-phase1";
import { currentStaff } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { toCsv, workbookBuffer } from "@/lib/tabular";

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return new NextResponse("Blocked", { status: 403 });
  const user = await currentStaff();
  if (!user || !can(user.role, "products.read")) return new NextResponse("Login required", { status: 401 });
  const url = new URL(request.url);
  const excel = url.searchParams.get("format") === "xlsx";
  if (url.searchParams.get("template") === "1") {
    return new NextResponse(new Uint8Array(workbookBuffer([], PHASE1_EXPORT_COLUMNS)), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": "attachment; filename=conmart-catalog-template.xlsx",
      },
    });
  }
  const rows = catalogExportRows({
    cityId: Number(url.searchParams.get("city") || 0) || 0,
    storeId: user.storeId || Number(url.searchParams.get("store") || 0) || 0,
    categoryId: Number(url.searchParams.get("category") || 0) || 0,
  });
  if (excel) {
    return new NextResponse(new Uint8Array(workbookBuffer(rows, PHASE1_EXPORT_COLUMNS)), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": "attachment; filename=conmart-catalog.xlsx",
      },
    });
  }
  return new NextResponse(toCsv(rows, PHASE1_EXPORT_COLUMNS), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=conmart-catalog.csv" },
  });
}
