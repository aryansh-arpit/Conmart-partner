import { riderStatus } from "@/lib/actions/admin";
import { bootstrap } from "@/lib/bootstrap";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function RiderPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  bootstrap();
  const user = await requireStaff("rider");
  const { ok } = await searchParams;
  const rows = getSqlite()
    .prepare(`SELECT id, number, status, guest_name as name, guest_phone as phone, address_line as address, area, pincode, landmark, total_paise as total, payment_method as method
      FROM orders WHERE rider_id = ? AND status IN ('confirmed','out_for_delivery') ORDER BY id`)
    .all(user.id) as { id: number; number: string; status: string; name: string; phone: string; address: string; area: string; pincode: string; landmark: string; total: number; method: string }[];
  return (
    <main className="mx-auto min-h-dvh max-w-lg space-y-3 bg-paper px-4 py-4">
      <h1 className="display text-4xl">Today's drops</h1>
      <p className="text-sm text-steel">{user.name}</p>
      {ok ? <p className="text-sm">{ok}</p> : null}
      {!rows.length ? <p>No orders assigned.</p> : null}
      {rows.map((order) => (
        <article key={order.id} className="rounded-2xl border border-line bg-white p-3">
          <p className="font-semibold">{order.number}</p>
          <p>{order.name}</p>
          <a className="text-navy" href={`tel:${order.phone}`}>{order.phone}</a>
          <p className="text-sm">{order.address}, {order.area} {order.landmark} {order.pincode}</p>
          <a className="text-sm text-navy" href={`https://maps.google.com/?q=${encodeURIComponent(`${order.address} ${order.pincode}`)}`}>Open map</a>
          <p className="mt-1 text-sm">{formatInr(order.total)} · {order.method} · {order.status.replaceAll("_", " ")}</p>
          <form action={riderStatus} className="mt-2">
            <input type="hidden" name="id" value={order.id} />
            <input type="hidden" name="status" value={order.status === "confirmed" ? "out_for_delivery" : "delivered"} />
            <button className="h-12 w-full rounded-xl bg-navy font-semibold text-white">{order.status === "confirmed" ? "Out for delivery" : "Mark delivered"}</button>
          </form>
        </article>
      ))}
    </main>
  );
}
