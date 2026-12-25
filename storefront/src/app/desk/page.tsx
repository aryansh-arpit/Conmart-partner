import { TestTag } from "@/components/test-tag";
import { acceptOrder } from "@/lib/actions/admin";
import { bootstrap } from "@/lib/bootstrap";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr, formatWhen } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function OpsPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  bootstrap();
  const user = await requireStaff("ops");
  const { ok } = await searchParams;
  const rows = getSqlite()
    .prepare(`SELECT id, number, guest_name as name, guest_phone as phone, address_line as address, pincode, total_paise as total, created_at as createdAt, status, is_test as isTest
      FROM orders WHERE status = 'placed' AND (@store = 0 OR store_id = @store OR store_id IS NULL) ORDER BY id`)
    .all({ store: user.storeId || 0 }) as { id: number; number: string; name: string; phone: string; address: string; pincode: string; total: number; createdAt: string; status: string; isTest: number }[];
  return (
    <main className="mx-auto min-h-dvh max-w-lg space-y-3 px-4 py-4">
      <h1 className="display text-4xl">Store desk</h1>
      <p className="text-sm text-steel">{user.name}. Accept a placed order and it moves to confirmed.</p>
      {ok ? <p className="text-sm">{ok}</p> : null}
      {!rows.length ? <p>No orders waiting.</p> : null}
      {rows.map((order) => (
        <article key={order.id} className="rounded-2xl border border-line bg-white p-3">
          <p className="font-semibold">{order.number}<TestTag on={order.isTest} /> · {formatInr(order.total)}</p>
          <p className="text-sm">{order.name} · {order.phone}</p>
          <p className="text-sm">{order.address} {order.pincode}</p>
          <p className="text-xs text-steel">{formatWhen(order.createdAt)}</p>
          <form action={acceptOrder} className="mt-2">
            <input type="hidden" name="id" value={order.id} />
            <button className="h-12 w-full rounded-xl bg-amber font-semibold text-navy">Accept</button>
          </form>
        </article>
      ))}
    </main>
  );
}
