import { requireStaff } from "@/lib/auth";
import { listExceptions } from "@/lib/ops/exceptions";
import { assignExceptionAction } from "@/lib/actions/exceptions";
import { getSqlite } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function ExceptionsPage() {
  await requireStaff("orders.read");
  const rows = listExceptions();
  const staff = getSqlite().prepare(`SELECT id, name FROM staff WHERE active = 1 ORDER BY name`).all() as { id: number; name: string }[];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Exceptions</h1>
      <p className="text-sm text-steel">Unassigned too long, short pick, failed delivery, COD mismatch, OTP locked, and late orders. Repeating SLA alerts for stuck stages are on <a href="/admin/alerts" className="font-semibold text-navy">Live alerts</a>.</p>
      {!rows.length ? <p>No open exceptions.</p> : null}
      {rows.map((row) => (
        <article key={row.id} className="space-y-2 rounded-2xl border border-line bg-white p-3">
          <p className="font-semibold">
            {row.orderNumber} · {row.kind}
          </p>
          <p className="text-sm">{row.reason}</p>
          <p className="text-sm text-steel">
            Owner: {row.ownerName || "unassigned"} · Due: {row.dueAt || "—"}
          </p>
          <form action={assignExceptionAction} className="flex flex-wrap gap-2">
            <input type="hidden" name="id" value={row.id} />
            <select name="ownerStaffId" className="h-11 rounded-lg border border-line px-2">
              {staff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
            <input name="dueAt" type="datetime-local" className="h-11 rounded-lg border border-line px-2" />
            <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Assign</button>
          </form>
        </article>
      ))}
    </div>
  );
}
