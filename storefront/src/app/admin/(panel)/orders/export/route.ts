import { NextResponse } from "next/server";
import { exportAdminOrders } from "@/lib/admin-phase1";
import { currentStaff } from "@/lib/auth";
import { formatInr } from "@/lib/money";
import { can } from "@/lib/permissions";
import { toCsv, workbookBuffer } from "@/lib/tabular";

const COLUMNS = ["number", "status", "customer", "phone", "city", "store", "payment_method", "payment_status", "total", "created_at", "rider"] as const;

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return new NextResponse("Blocked", { status: 403 });
  const user = await currentStaff();
  if (!user || !can(user.role, "orders.read")) return new NextResponse("Login required", { status: 401 });
  const url = new URL(request.url);
  const rows = exportAdminOrders({
    tab: url.searchParams.get("tab") || url.searchParams.get("status") || "all",
    q: url.searchParams.get("q") || "",
    from: url.searchParams.get("from") || "",
    to: url.searchParams.get("to") || "",
    cityId: Number(url.searchParams.get("city") || 0) || 0,
    storeId: user.storeId || Number(url.searchParams.get("store") || 0) || 0,
    payment: url.searchParams.get("payment") || "",
    paymentStatus: url.searchParams.get("paymentStatus") || "",
    page: 1,
    perPage: 50,
  }).map((row) => ({
    number: row.number,
    status: row.status,
    customer: row.name,
    phone: row.phone,
    city: row.city,
    store: row.store || "",
    payment_method: row.paymentMethod,
    payment_status: row.paymentStatus,
    total: formatInr(row.total),
    created_at: row.createdAt,
    rider: row.rider,
  }));
  if (url.searchParams.get("format") === "xlsx") {
    return new NextResponse(new Uint8Array(workbookBuffer(rows, COLUMNS)), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": "attachment; filename=conmart-orders.xlsx",
      },
    });
  }
  return new NextResponse(toCsv(rows, COLUMNS), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=conmart-orders.csv" },
  });
}
