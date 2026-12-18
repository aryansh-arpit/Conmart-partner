import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatWhen } from "@/lib/money";

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string; actor?: string; action?: string; from?: string; to?: string }> }) {
  await requireStaff("audit.read");
  const query = await searchParams;
  const q = query.q || "";
  const actor = query.actor || "";
  const action = query.action || "";
  const from = query.from || "";
  const to = query.to || "";
  const start = /^\d{4}-\d{2}-\d{2}$/.test(from) ? new Date(`${from}T00:00:00+05:30`).toISOString() : "";
  const end = /^\d{4}-\d{2}-\d{2}$/.test(to) ? new Date(`${to}T23:59:59.999+05:30`).toISOString() : "";
  const rows = getSqlite()
    .prepare(
      `SELECT a.created_at as createdAt, a.action, a.entity, a.entity_id as entityId, a.detail, COALESCE(s.email, '') as email
       FROM audit_log a LEFT JOIN staff s ON s.id = a.staff_id
       WHERE (@q = '' OR a.action LIKE @like OR a.entity LIKE @like OR a.detail LIKE @like OR a.entity_id LIKE @like OR COALESCE(s.email,'') LIKE @like)
         AND (@actor = '' OR COALESCE(s.email,'') = @actor)
         AND (@action = '' OR a.action = @action)
         AND (@start = '' OR a.created_at >= @start)
         AND (@end = '' OR a.created_at <= @end)
       ORDER BY a.id DESC LIMIT 300`,
    )
    .all({ q, like: `%${q}%`, actor, action, start, end }) as { createdAt: string; action: string; entity: string; entityId: string; detail: string; email: string }[];
  const actors = getSqlite().prepare("SELECT DISTINCT email FROM staff ORDER BY email").all() as { email: string }[];
  const actions = getSqlite().prepare("SELECT DISTINCT action FROM audit_log ORDER BY action").all() as { action: string }[];
  const params = new URLSearchParams({ q, actor, action, from, to });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-4xl">Audit log</h1>
        <div className="flex gap-3 text-sm">
          <Link className="underline" href={`/admin/audit/export?${params}&format=csv`}>CSV</Link>
          <Link className="underline" href={`/admin/audit/export?${params}&format=xlsx`}>Excel</Link>
        </div>
      </div>
      <form className="grid gap-2 md:grid-cols-5">
        <input name="q" defaultValue={q} placeholder="Search" className="h-11 rounded-lg border border-line px-2" />
        <select name="actor" defaultValue={actor} className="h-11 rounded-lg border border-line px-2"><option value="">Any actor</option>{actors.map((row) => <option key={row.email}>{row.email}</option>)}</select>
        <select name="action" defaultValue={action} className="h-11 rounded-lg border border-line px-2"><option value="">Any action</option>{actions.map((row) => <option key={row.action}>{row.action}</option>)}</select>
        <input type="date" name="from" defaultValue={from} className="h-11 rounded-lg border border-line px-2" />
        <input type="date" name="to" defaultValue={to} className="h-11 rounded-lg border border-line px-2" />
        <button className="h-11 rounded-lg bg-navy text-sm text-white">Filter</button>
      </form>
      <ul className="space-y-1 text-sm">
        {rows.map((row) => <li key={row.createdAt + row.action + row.entityId + row.detail}>{formatWhen(row.createdAt)} · {row.email || "system"} · {row.action} · {row.entity} {row.entityId} · {row.detail}</li>)}
      </ul>
    </div>
  );
}
