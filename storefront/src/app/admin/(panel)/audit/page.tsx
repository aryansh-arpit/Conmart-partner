import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatWhen } from "@/lib/money";

export default async function AuditPage() {
  await requireStaff("audit.read");
  const rows = getSqlite().prepare("SELECT a.created_at as createdAt, a.action, a.entity, a.entity_id as entityId, a.detail, s.email FROM audit_log a LEFT JOIN staff s ON s.id = a.staff_id ORDER BY a.id DESC LIMIT 200").all() as { createdAt: string; action: string; entity: string; entityId: string; detail: string; email: string | null }[];
  return (
    <div>
      <h1 className="display mb-3 text-4xl">Audit log</h1>
      <ul className="space-y-1 text-sm">
        {rows.map((row) => <li key={row.createdAt + row.action + row.entityId}>{formatWhen(row.createdAt)} · {row.email || "system"} · {row.action} · {row.entity} {row.entityId} · {row.detail}</li>)}
      </ul>
    </div>
  );
}
