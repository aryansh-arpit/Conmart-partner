import Link from "next/link";
import { TestTag } from "@/components/test-tag";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr, formatWhen } from "@/lib/money";
import { ORDER_STATUSES } from "@/lib/permissions";

const TONE: Record<string, string> = {
  placed: "border-amber",
  confirmed: "border-navy",
  out_for_delivery: "border-navy-2",
  delivered: "border-ok",
  cancelled: "border-bad",
};

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ city?: string; store?: string }> }) {
  const user = await requireStaff("orders.read");
  const query = await searchParams;
  const cityId = Number(query.city || 0) || (0);
  const storeId = user.storeId || Number(query.store || 0);
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const rows = getSqlite()
    .prepare(
      `SELECT o.id, o.number, o.status, o.total_paise as total, o.guest_name as name, o.guest_phone as phone, o.is_test as isTest,
        o.pincode, o.created_at as createdAt, c.name as city, s.name as store, r.name as rider
       FROM orders o
       JOIN cities c ON c.id = o.city_id
       LEFT JOIN stores s ON s.id = o.store_id
       LEFT JOIN staff r ON r.id = o.rider_id
       WHERE (@city = 0 OR o.city_id = @city) AND (@store = 0 OR o.store_id = @store)
       ORDER BY o.id DESC LIMIT 200`,
    )
    .all({ city: cityId, store: storeId }) as {
      id: number; number: string; status: string; total: number; name: string; phone: string; pincode: string; createdAt: string; city: string; store: string | null; rider: string | null; isTest: number;
    }[];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Orders</h1>
      <form className="flex flex-wrap gap-2">
        <select name="city" defaultValue={String(cityId || "")} className="h-11 rounded-lg border border-line bg-white px-2">
          <option value="">All cities</option>
          {cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
        </select>
        <button className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Filter</button>
      </form>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        {ORDER_STATUSES.map((status) => (
          <section key={status} className={`rounded-2xl border-t-4 bg-white p-2 ${TONE[status]}`}>
            <h2 className="px-1 py-1 text-sm font-semibold capitalize">{status.replaceAll("_", " ")}</h2>
            <div className="space-y-2">
              {rows.filter((order) => order.status === status).map((order) => (
                <Link key={order.id} href={`/admin/orders/${order.id}`} className="block rounded-xl border border-line p-2 text-sm">
                  <p className="font-semibold">{order.number}<TestTag on={order.isTest} /></p>
                  <p>{order.name} · {order.city}</p>
                  <p className="text-steel">{formatInr(order.total)} · {order.pincode}</p>
                  <p className="text-xs text-steel">{formatWhen(order.createdAt)}{order.rider ? ` · ${order.rider}` : ""}</p>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
