import { NextResponse } from "next/server";
import { currentStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { staffCan } from "@/lib/phase23-read";
import { toCsv, workbookBuffer } from "@/lib/tabular";

const COLUMNS = ["code", "distance_km", "eta_minutes", "enabled"] as const;

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return new NextResponse("Blocked", { status: 403 });
  const user = await currentStaff();
  if (!user || !staffCan(user, "cities.manage")) return new NextResponse("Login required", { status: 401 });
  const { id } = await context.params;
  const rows = getSqlite()
    .prepare("SELECT code, distance_km as distance_km, eta_minutes as eta_minutes, enabled FROM pincodes WHERE city_id = ? ORDER BY code")
    .all(Number(id)) as { code: string; distance_km: number; eta_minutes: number | null; enabled: number }[];
  const data = rows.map((row) => ({ code: row.code, distance_km: String(row.distance_km), eta_minutes: row.eta_minutes == null ? "" : String(row.eta_minutes), enabled: row.enabled ? "1" : "0" }));
  const url = new URL(request.url);
  if (url.searchParams.get("format") === "xlsx") {
    return new NextResponse(new Uint8Array(workbookBuffer(data, COLUMNS)), {
      headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename=pincodes-${id}.xlsx` },
    });
  }
  return new NextResponse(toCsv(data, COLUMNS), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename=pincodes-${id}.csv` },
  });
}
