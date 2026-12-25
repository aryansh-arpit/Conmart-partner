import Link from "next/link";
import { TestTag } from "@/components/test-tag";
import { ORDER_TABS, adminHref, listAdminOrders } from "@/lib/admin-phase1";
import { resolveAdminScope } from "@/lib/admin-scope";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr, formatWhen } from "@/lib/money";

const LABELS: Record<string, string> = {
  all: "All",
  placed: "Placed",
  confirmed: "Confirmed",
  packing: "Packing",
  dispatched: "Dispatched",
  out_for_delivery: "Out for Delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireStaff("orders.read");
  const query = await searchParams;
  const scope = await resolveAdminScope(query);
  const cityId = user.storeId ? 0 : scope.cityId;
  const storeId = user.storeId || scope.storeId;
  const tab = query.tab || query.status || "all";
  const perPage = query.per === "50" ? 50 : 25;
  const listed = listAdminOrders({
    tab,
    q: query.q || "",
    from: query.from || "",
    to: query.to || "",
    cityId,
    storeId,
    payment: query.payment || "",
    paymentStatus: query.paymentStatus || "",
    page: Number(query.page || 1) || 1,
    perPage,
  });
  const cities = getSqlite().prepare(`SELECT id, name FROM cities ORDER BY name`).all() as { id: number; name: string }[];
  const stores = getSqlite().prepare(`SELECT id, name, city_id as cityId FROM stores ORDER BY name`).all() as { id: number; name: string; cityId: number }[];
  const keep = {
    city: cityId,
    store: storeId,
    tab: listed.tab,
    q: query.q || "",
    from: query.from || "",
    to: query.to || "",
    payment: query.payment || "",
    paymentStatus: query.paymentStatus || "",
    per: String(perPage),
  };
  const pages = Math.max(1, Math.ceil(listed.total / listed.perPage));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-3xl sm:text-4xl">Orders</h1>
        <div className="flex gap-3 text-sm font-semibold">
          <a href={adminHref("/admin/orders/export", keep)}>CSV</a>
          <a href={adminHref("/admin/orders/export", { ...keep, format: "xlsx" })}>Excel</a>
        </div>
      </div>
      {query.ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{query.ok}</p> : null}
      {query.error ? <p className="text-sm text-bad">{query.error}</p> : null}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {ORDER_TABS.map((item) => (
          <Link key={item} href={adminHref("/admin/orders", keep, { tab: item, page: "" })} className={`shrink-0 rounded-full px-3 py-2 text-sm font-semibold ${listed.tab === item ? "bg-navy text-white" : "bg-white"}`}>
            {LABELS[item]} {listed.counts[item]}
          </Link>
        ))}
      </div>
      <form className="grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
        <input type="hidden" name="tab" value={listed.tab} />
        <input name="q" defaultValue={query.q || ""} placeholder="Order, phone, or name" className="h-11 rounded-lg border border-line px-3 text-base" />
        <input type="date" name="from" defaultValue={query.from || ""} className="h-11 rounded-lg border border-line px-2 text-base" aria-label="From" />
        <input type="date" name="to" defaultValue={query.to || ""} className="h-11 rounded-lg border border-line px-2 text-base" aria-label="To" />
        <select name="city" defaultValue={String(cityId)} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
          <option value="0">All cities</option>
          {cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
        </select>
        <select name="store" defaultValue={String(storeId)} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
          <option value="0">All stores</option>
          {stores.filter((store) => !cityId || store.cityId === cityId).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
        </select>
        <select name="payment" defaultValue={query.payment || ""} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
          <option value="">COD and online</option>
          <option value="cod">COD</option>
          <option value="online">Online</option>
        </select>
        <select name="paymentStatus" defaultValue={query.paymentStatus || ""} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
          <option value="">Any payment status</option>
          <option value="pending">Pending</option>
          <option value="paid">Paid</option>
          <option value="collected">Collected</option>
          <option value="refunded">Refunded</option>
          <option value="partially_refunded">Partially refunded</option>
          <option value="failed">Failed</option>
        </select>
        <select name="per" defaultValue={String(perPage)} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
          <option value="25">25 / page</option>
          <option value="50">50 / page</option>
        </select>
        <button className="h-11 rounded-lg bg-navy text-sm font-semibold text-white">Filter</button>
      </form>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="border-b border-line text-steel"><tr><th className="p-2">Order</th><th>Customer</th><th>City</th><th>Payment</th><th>Total</th><th>Rider</th></tr></thead>
          <tbody>
            {listed.rows.map((order) => (
              <tr key={order.id} className="border-b border-line">
                <td className="p-2">
                  <Link href={`/admin/orders/${order.id}`} className="font-semibold">{order.number}</Link>
                  <TestTag on={order.isTest} />
                  <p className="text-xs capitalize text-steel">{order.status.replaceAll("_", " ")} · {formatWhen(order.createdAt)}</p>
                </td>
                <td className="p-2">{order.name}<p className="text-xs text-steel">{order.phone}</p></td>
                <td className="p-2">{order.city}{order.store ? <p className="text-xs text-steel">{order.store}</p> : null}</td>
                <td className="p-2 uppercase">{order.paymentMethod}<p className="text-xs capitalize text-steel">{order.paymentStatus.replaceAll("_", " ")}</p></td>
                <td className="p-2">{formatInr(order.total)}</td>
                <td className="p-2">{order.rider || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!listed.rows.length ? <p className="text-sm text-steel">No orders in this tab.</p> : null}
      <div className="flex gap-2 text-sm font-semibold">
        {listed.page > 1 ? <Link className="inline-flex h-11 items-center rounded-lg border border-line px-3" href={adminHref("/admin/orders", keep, { page: listed.page - 1 })}>Previous</Link> : null}
        {listed.page < pages ? <Link className="inline-flex h-11 items-center rounded-lg border border-line px-3" href={adminHref("/admin/orders", keep, { page: listed.page + 1 })}>Next</Link> : null}
        <span className="inline-flex h-11 items-center text-steel">Page {listed.page} of {pages}</span>
      </div>
    </div>
  );
}
