import { notFound } from "next/navigation";
import { saveCustomer } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr, formatWhen } from "@/lib/money";
import { can } from "@/lib/permissions";

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  const user = await requireStaff("customers.read");
  const { id } = await params;
  const { ok } = await searchParams;
  const customer = getSqlite().prepare("SELECT * FROM customers WHERE id = ?").get(Number(id)) as Record<string, string | number> | undefined;
  if (!customer) notFound();
  const orders = getSqlite().prepare("SELECT number, status, total_paise as total, created_at as createdAt FROM orders WHERE customer_id = ? ORDER BY id DESC").all(customer.id) as { number: string; status: string; total: number; createdAt: string }[];
  const khata = getSqlite().prepare("SELECT amount_paise as amount, note, created_at as createdAt FROM khata_entries WHERE customer_id = ? ORDER BY id DESC").all(customer.id) as { amount: number; note: string; createdAt: string }[];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">{customer.name || customer.phone}</h1>
      {ok ? <p className="text-sm">{ok}</p> : null}
      {can(user.role, "customers.write") ? (
        <form action={saveCustomer} className="grid gap-2 md:grid-cols-2">
          <input type="hidden" name="id" value={String(customer.id)} />
          <input name="name" defaultValue={String(customer.name)} className="h-11 rounded-lg border border-line px-2" />
          <input name="email" defaultValue={String(customer.email)} className="h-11 rounded-lg border border-line px-2" />
          <input name="gstin" defaultValue={String(customer.gstin)} placeholder="GSTIN" className="h-11 rounded-lg border border-line px-2" />
          <input name="limit" defaultValue={Number(customer.khata_limit_paise) / 100} placeholder="Khata limit ₹" className="h-11 rounded-lg border border-line px-2" />
          <input name="adjust" placeholder="Khata adjustment ₹ (minus to record a payment)" className="h-11 rounded-lg border border-line px-2" />
          <input name="adjust_note" placeholder="Adjustment note" className="h-11 rounded-lg border border-line px-2" />
          <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Save customer</button>
        </form>
      ) : null}
      <p className="text-sm">Balance owed {formatInr(Number(customer.khata_balance_paise))}</p>
      <section>
        <h2 className="font-semibold">Orders</h2>
        {orders.map((order) => <p key={order.number} className="text-sm">{order.number} · {order.status} · {formatInr(order.total)} · {formatWhen(order.createdAt)}</p>)}
      </section>
      <section>
        <h2 className="font-semibold">Khata</h2>
        {khata.map((entry) => <p key={entry.createdAt + entry.note} className="text-sm">{formatWhen(entry.createdAt)} · {formatInr(entry.amount)} · {entry.note}</p>)}
      </section>
    </div>
  );
}
