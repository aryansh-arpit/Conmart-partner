import Link from "next/link";
import { Tx } from "@/components/language";
import { adminOrderStatus } from "@/components/admin-ui";
import { globalAdminSearch } from "@/lib/admin-phase1";
import { resolveAdminScope } from "@/lib/admin-scope";
import { requireStaff } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";

export default async function AdminSearchPage({ searchParams }: { searchParams: Promise<{ q?: string; city?: string; store?: string }> }) {
  await requireStaff("dashboard");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const scope = await resolveAdminScope(query);
  const result = globalAdminSearch(query.q || "", scope);
  return (
    <div className="space-y-4">
      <h1 className="display text-3xl font-semibold sm:text-4xl"><Tx k="admin_search_title" /></h1>
      <form action="/admin/search" className="flex gap-2">
        <input name="q" defaultValue={query.q || ""} placeholder={t(lang, "admin_search_all_ph")} className="h-11 flex-1 rounded-lg border border-line px-3 text-base" />
        <input type="hidden" name="city" value={scope.cityId} />
        <input type="hidden" name="store" value={scope.storeId} />
        <button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_search" /></button>
      </form>
      <section className="rounded-2xl border border-line bg-white p-3">
        <h2 className="font-semibold"><Tx k="admin_nav_products" /></h2>
        {!result.products.length ? <p className="text-sm text-steel"><Tx k="admin_no_products_s" /></p> : null}
        {result.products.map((product) => <p key={product.id} className="mt-1 text-sm"><Link href={`/admin/products/${product.id}`} className="font-semibold text-navy">{product.name}</Link> · {product.sku} {product.brand}</p>)}
      </section>
      <section className="rounded-2xl border border-line bg-white p-3">
        <h2 className="font-semibold"><Tx k="admin_nav_orders" /></h2>
        {!result.orders.length ? <p className="text-sm text-steel"><Tx k="admin_no_orders_s" /></p> : null}
        {result.orders.map((order) => <p key={order.id} className="mt-1 text-sm"><Link href={`/admin/orders/${order.id}`} className="font-semibold text-navy">{order.number}</Link> · {order.name} · {order.phone} · {adminOrderStatus(lang, order.status)}</p>)}
      </section>
      <section className="rounded-2xl border border-line bg-white p-3">
        <h2 className="font-semibold"><Tx k="admin_nav_customers" /></h2>
        {!result.customers.length ? <p className="text-sm text-steel"><Tx k="admin_no_customers_s" /></p> : null}
        {result.customers.map((customer) => <p key={customer.id} className="mt-1 text-sm"><Link href={`/admin/customers/${customer.id}`} className="font-semibold text-navy">{customer.name || t(lang, "customer")}</Link> · {customer.phone}</p>)}
      </section>
    </div>
  );
}
