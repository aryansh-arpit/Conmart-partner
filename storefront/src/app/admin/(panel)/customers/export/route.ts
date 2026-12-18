import { NextResponse } from "next/server";
import { currentStaff } from "@/lib/auth";
import { formatInr, formatWhen } from "@/lib/money";
import { listCustomers } from "@/lib/phase23-data";
import { staffCan } from "@/lib/phase23-read";
import { displayPhone } from "@/lib/phone";
import { toCsv, workbookBuffer } from "@/lib/tabular";

const COLUMNS = ["name", "phone", "email", "gstin", "city", "orders", "ltv", "last_order", "blocked"] as const;

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return new NextResponse("Blocked", { status: 403 });
  const user = await currentStaff();
  if (!user || !staffCan(user, "customers.read")) return new NextResponse("Login required", { status: 401 });
  const url = new URL(request.url);
  const { rows } = listCustomers({ q: url.searchParams.get("q") || "", cityId: Number(url.searchParams.get("city") || 0) || 0, page: 1, pageSize: 5000 });
  const data = rows.map((row) => ({
    name: row.name,
    phone: row.phone ? displayPhone(row.phone) : "",
    email: row.email,
    gstin: row.gstin,
    city: row.city,
    orders: String(row.orders),
    ltv: formatInr(row.ltv),
    last_order: row.lastOrder ? formatWhen(row.lastOrder) : "",
    blocked: row.blocked ? "yes" : "no",
  }));
  if (url.searchParams.get("format") === "xlsx") {
    return new NextResponse(new Uint8Array(workbookBuffer(data, COLUMNS)), {
      headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": "attachment; filename=conmart-customers.xlsx" },
    });
  }
  return new NextResponse(toCsv(data, COLUMNS), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=conmart-customers.csv" },
  });
}
