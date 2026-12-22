import Link from "next/link";
import { Tx } from "@/components/language";
import { TestTag } from "@/components/test-tag";
import { adminFlash, adminOrderStatus, adminPayStatus } from "@/components/admin-ui";
import { ORDER_TABS, adminHref, listAdminOrders } from "@/lib/admin-phase1";
import { resolveAdminScope } from "@/lib/admin-scope";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr, formatWhen } from "@/lib/money";

function paymentLabel(lang: Lang, method: string) {
  if (method === "cod") return t(lang, "pay_cod");
  if (method === "razorpay") return t(lang, "pay_razorpay");
  if (method === "khata") return t(lang, "pay_khata");
  return method.toUpperCase();
}

const LABELS: Record<string, MessageKey> = {
  all: "status_all",
  placed: "status_placed",
  confirmed: "status_confirmed",
  packing: "status_packing",
  out_for_delivery: "status_ofd",
  delivered: "status_delivered",
  cancelled: "status_cancelled",
};

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireStaff("orders.read");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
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
        <h1 className="display text-3xl font-semibold sm:text-4xl"><Tx k="admin_nav_orders" /></h1>
        <div className="flex gap-3 text-sm font-medium">
          <a href={adminHref("/admin/orders/export", keep)}><Tx k="admin_csv" /></a>
          <a href={adminHref("/admin/orders/export", { ...keep, format: "xlsx" })}><Tx k="admin_excel" /></a>
        </div>
      </div>
      {query.ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{adminFlash(lang, query.ok)}</p> : null}
      {query.error ? <p className="text-sm text-bad">{adminFlash(lang, query.error)}</p> : null}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {ORDER_TABS.map((item) => (
          <Link key={item} href={adminHref("/admin/orders", keep, { tab: item, page: "" })} className={`shrink-0 rounded-full px-3 py-2 text-sm font-medium ${listed.tab === item ? "bg-navy text-white" : "bg-white"}`}>
            <Tx k={LABELS[item]} /> {listed.counts[item]}
          </Link>
        ))}
      </div>
      <form className="grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
        <input type="hidden" name="tab" value={listed.tab} />
        <input name="q" defaultValue={query.q || ""} placeholder={t(lang, "admin_order_search_ph")} className="h-11 rounded-lg border border-line px-3 text-base" />
        <input type="date" name="from" defaultValue={query.from || ""} className="h-11 rounded-lg border border-line px-2 text-base" aria-label={t(lang, "admin_from")} />
        <input type="date" name="to" defaultValue={query.to || ""} className="h-11 rounded-lg border border-line px-2 text-base" aria-label={t(lang, "admin_to")} />
        <select name="city" defaultValue={String(cityId)} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
          <option value="0">{t(lang, "admin_all_cities")}</option>
          {cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
        </select>
        <select name="store" defaultValue={String(storeId)} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
          <option value="0">{t(lang, "admin_all_stores")}</option>
          {stores.filter((store) => !cityId || store.cityId === cityId).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
        </select>
        <select name="payment" defaultValue={query.payment || ""} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
          <option value="">{t(lang, "admin_cod_and_online")}</option>
          <option value="cod">COD</option>
          <option value="online">{t(lang, "admin_online")}</option>
        </select>
        <select name="paymentStatus" defaultValue={query.paymentStatus || ""} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
          <option value="">{t(lang, "admin_any_pay")}</option>
          <option value="pending">{t(lang, "admin_pending")}</option>
          <option value="paid">{t(lang, "admin_paid")}</option>
          <option value="refunded">{t(lang, "admin_refunded")}</option>
          <option value="partially_refunded">{t(lang, "admin_partial_refund")}</option>
          <option value="failed">{t(lang, "admin_pay_failed")}</option>
        </select>
        <select name="per" defaultValue={String(perPage)} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
          <option value="25">{t(lang, "admin_per_25")}</option>
          <option value="50">{t(lang, "admin_per_50")}</option>
        </select>
        <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_filter" /></button>
      </form>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="border-b border-line text-steel"><tr><th className="p-2 font-medium"><Tx k="admin_order" /></th><th className="font-medium"><Tx k="customer" /></th><th className="font-medium"><Tx k="admin_city" /></th><th className="font-medium"><Tx k="admin_payment" /></th><th className="font-medium"><Tx k="total" /></th><th className="font-medium"><Tx k="admin_rider" /></th></tr></thead>
          <tbody>
            {listed.rows.map((order) => (
              <tr key={order.id} className="border-b border-line">
                <td className="p-2">
                  <Link href={`/admin/orders/${order.id}`} className="font-semibold">{order.number}</Link>
                  <TestTag on={order.isTest} />
                  <p className="text-xs text-steel">{adminOrderStatus(lang, order.status)} · {formatWhen(order.createdAt, lang)}</p>
                </td>
                <td className="p-2">{order.name}<p className="text-xs text-steel">{order.phone}</p></td>
                <td className="p-2">{order.city}{order.store ? <p className="text-xs text-steel">{order.store}</p> : null}</td>
                <td className="p-2">{paymentLabel(lang, order.paymentMethod)}<p className="text-xs text-steel">{adminPayStatus(lang, order.paymentStatus)}</p></td>
                <td className="p-2">{formatInr(order.total)}</td>
                <td className="p-2">{order.rider || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!listed.rows.length ? <p className="text-sm text-steel"><Tx k="admin_orders_empty" /></p> : null}
      <div className="flex gap-2 text-sm font-medium">
        {listed.page > 1 ? <Link className="inline-flex h-11 items-center rounded-lg border border-line px-3" href={adminHref("/admin/orders", keep, { page: listed.page - 1 })}><Tx k="admin_prev" /></Link> : null}
        {listed.page < pages ? <Link className="inline-flex h-11 items-center rounded-lg border border-line px-3" href={adminHref("/admin/orders", keep, { page: listed.page + 1 })}><Tx k="admin_next" /></Link> : null}
        <span className="inline-flex h-11 items-center text-steel">{t(lang, "admin_page_of", { page: listed.page, pages })}</span>
      </div>
    </div>
  );
}
