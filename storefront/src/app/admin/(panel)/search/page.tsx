import Link from "next/link";
import { globalAdminSearch } from "@/lib/admin-phase1";
import { resolveAdminScope } from "@/lib/admin-scope";
import { requireStaff } from "@/lib/auth";

export default async function AdminSearchPage({ searchParams }: { searchParams: Promise<{ q?: string; city?: string; store?: string }> }) {
  await requireStaff("dashboard");
  const query = await searchParams;
  const scope = await resolveAdminScope(query);
  const result = globalAdminSearch(query.q || "", scope);
  return (
    <div className="space-y-4">
      <h1 className="display text-3xl sm:text-4xl">Search</h1>
      <form action="/admin/search" className="flex gap-2">
        <input name="q" defaultValue={query.q || ""} placeholder="Product, SKU, order, phone, customer" className="h-11 flex-1 rounded-lg border border-line px-3 text-base" />
        <input type="hidden" name="city" value={scope.cityId} />
        <input type="hidden" name="store" value={scope.storeId} />
        <button className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Search</button>
      </form>
      <section className="rounded-2xl border border-line bg-white p-3">
        <h2 className="font-semibold">Products</h2>
        {!result.products.length ? <p className="text-sm text-steel">No products.</p> : null}
        {result.products.map((product) => <p key={product.id} className="mt-1 text-sm"><Link href={`/admin/products/${product.id}`} className="font-semibold text-navy">{product.name}</Link> · {product.sku} {product.brand}</p>)}
      </section>
      <section className="rounded-2xl border border-line bg-white p-3">
        <h2 className="font-semibold">Orders</h2>
        {!result.orders.length ? <p className="text-sm text-steel">No orders.</p> : null}
        {result.orders.map((order) => <p key={order.id} className="mt-1 text-sm"><Link href={`/admin/orders/${order.id}`} className="font-semibold text-navy">{order.number}</Link> · {order.name} · {order.phone} · {order.status}</p>)}
      </section>
      <section className="rounded-2xl border border-line bg-white p-3">
        <h2 className="font-semibold">Customers</h2>
        {!result.customers.length ? <p className="text-sm text-steel">No customers.</p> : null}
        {result.customers.map((customer) => <p key={customer.id} className="mt-1 text-sm"><Link href={`/admin/customers/${customer.id}`} className="font-semibold text-navy">{customer.name || "Customer"}</Link> · {customer.phone}</p>)}
      </section>
    </div>
  );
}
