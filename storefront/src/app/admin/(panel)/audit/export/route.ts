import { NextResponse } from "next/server";
import { currentStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { staffCan } from "@/lib/phase23-read";
import { toCsv, workbookBuffer } from "@/lib/tabular";

const COLUMNS = ["created_at", "actor", "action", "entity", "entity_id", "detail"] as const;

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return new NextResponse("Blocked", { status: 403 });
  const user = await currentStaff();
  if (!user || !staffCan(user, "audit.read")) return new NextResponse("Login required", { status: 401 });
  const url = new URL(request.url);
  const q = url.searchParams.get("q") || "";
  const actor = url.searchParams.get("actor") || "";
  const action = url.searchParams.get("action") || "";
  const from = url.searchParams.get("from") || "";
  const to = url.searchParams.get("to") || "";
  const start = /^\d{4}-\d{2}-\d{2}$/.test(from) ? new Date(`${from}T00:00:00+05:30`).toISOString() : "";
  const end = /^\d{4}-\d{2}-\d{2}$/.test(to) ? new Date(`${to}T23:59:59.999+05:30`).toISOString() : "";
  const rows = getSqlite()
    .prepare(
      `SELECT a.created_at as created_at, COALESCE(s.email, 'system') as actor, a.action, a.entity, a.entity_id, a.detail
       FROM audit_log a LEFT JOIN staff s ON s.id = a.staff_id
       WHERE (@q = '' OR a.action LIKE @like OR a.detail LIKE @like OR COALESCE(s.email,'') LIKE @like)
         AND (@actor = '' OR COALESCE(s.email,'') = @actor)
         AND (@action = '' OR a.action = @action)
         AND (@start = '' OR a.created_at >= @start)
         AND (@end = '' OR a.created_at <= @end)
       ORDER BY a.id DESC LIMIT 5000`,
    )
    .all({ q, like: `%${q}%`, actor, action, start, end }) as Record<string, string>[];
  if (url.searchParams.get("format") === "xlsx") {
    return new NextResponse(new Uint8Array(workbookBuffer(rows, COLUMNS)), {
      headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": "attachment; filename=conmart-audit.xlsx" },
    });
  }
  return new NextResponse(toCsv(rows, COLUMNS), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=conmart-audit.csv" },
  });
}
