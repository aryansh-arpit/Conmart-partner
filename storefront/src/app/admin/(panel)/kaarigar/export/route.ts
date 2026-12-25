import { NextResponse } from "next/server";
import { currentStaff } from "@/lib/auth";
import { kaarigarRows } from "@/lib/phase23-data";
import { staffCan } from "@/lib/phase23-read";
import { formatInr } from "@/lib/money";
import { toCsv, workbookBuffer } from "@/lib/tabular";

const COLUMNS = ["name", "phone", "city", "code", "discount_percent", "commission_percent", "active", "earned", "paid", "pending"] as const;

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return new NextResponse("Blocked", { status: 403 });
  const user = await currentStaff();
  if (!user || !staffCan(user, "kaarigar.manage")) return new NextResponse("Login required", { status: 401 });
  const rows = kaarigarRows().map((row) => ({
    name: String(row.name || ""),
    phone: String(row.phone || ""),
    city: String(row.city || ""),
    code: String(row.code || ""),
    discount_percent: String(Number(row.discount_bps || 0) / 100),
    commission_percent: String(Number(row.commission_bps || 0) / 100),
    active: row.active ? "yes" : "no",
    earned: formatInr(Number(row.earned || 0)),
    paid: formatInr(Number(row.paid || 0)),
    pending: formatInr(Number(row.pending || 0)),
  }));
  const url = new URL(request.url);
  if (url.searchParams.get("format") === "xlsx") {
    return new NextResponse(new Uint8Array(workbookBuffer(rows, COLUMNS)), {
      headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": "attachment; filename=conmart-kaarigar.xlsx" },
    });
  }
  return new NextResponse(toCsv(rows, COLUMNS), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=conmart-kaarigar.csv" },
  });
}
