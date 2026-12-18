import { NextResponse } from "next/server";
import { currentStaff } from "@/lib/auth";
import { gstReport, salesReport } from "@/lib/phase23-data";
import { staffCan } from "@/lib/phase23-read";
import { formatInr } from "@/lib/money";
import { toCsv, workbookBuffer } from "@/lib/tabular";

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return new NextResponse("Blocked", { status: 403 });
  const user = await currentStaff();
  if (!user || !staffCan(user, "finance.read")) return new NextResponse("Login required", { status: 401 });
  const url = new URL(request.url);
  const from = url.searchParams.get("from") || "";
  const to = url.searchParams.get("to") || "";
  const cityId = Number(url.searchParams.get("city") || 0) || 0;
  const storeId = Number(url.searchParams.get("store") || 0) || 0;
  const payment = url.searchParams.get("payment") || "";
  const kind = url.searchParams.get("kind") === "gst" ? "gst" : "sales";
  const columns = kind === "gst" ? (["section", "key", "taxable", "cgst", "sgst", "igst", "tax"] as const) : (["number", "created_at", "city", "store", "payment", "status", "total"] as const);
  const rows = kind === "gst"
    ? (() => {
        const report = gstReport({ from, to, cityId, storeId });
        return [
          ...report.byHsn.map((row) => ({ section: "hsn", key: row.key, taxable: formatInr(row.taxablePaise), cgst: formatInr(row.cgstPaise), sgst: formatInr(row.sgstPaise), igst: formatInr(row.igstPaise), tax: formatInr(row.totalTaxPaise) })),
          ...report.byRate.map((row) => ({ section: "rate", key: row.key, taxable: formatInr(row.taxablePaise), cgst: formatInr(row.cgstPaise), sgst: formatInr(row.sgstPaise), igst: formatInr(row.igstPaise), tax: formatInr(row.totalTaxPaise) })),
        ];
      })()
    : salesReport({ from, to, cityId, storeId, payment }).rows.map((row) => ({
        number: row.number,
        created_at: row.createdAt,
        city: row.city,
        store: row.store,
        payment: row.payment,
        status: row.status,
        total: formatInr(row.total),
      }));
  if (url.searchParams.get("format") === "xlsx") {
    return new NextResponse(new Uint8Array(workbookBuffer(rows, columns)), {
      headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename=conmart-${kind}.xlsx` },
    });
  }
  return new NextResponse(toCsv(rows, columns), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename=conmart-${kind}.csv` },
  });
}
