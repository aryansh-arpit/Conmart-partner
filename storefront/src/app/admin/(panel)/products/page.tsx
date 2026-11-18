import Link from "next/link";
import { importCatalog } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr } from "@/lib/money";
import { can } from "@/lib/permissions";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ q?: string; ok?: string }> }) {
  const user = await requireStaff("products.read");
  const { q = "", ok } = await searchParams;
  const rows = getSqlite()
    .prepare(
      `SELECT p.id, p.name, p.sku, p.enabled, v.price_paise as price,
        (SELECT COALESCE(SUM(qty),0) FROM inventory i WHERE i.variant_id = v.id) as qty
       FROM products p
       JOIN variants v ON v.id = (SELECT id FROM variants WHERE product_id = p.id ORDER BY id LIMIT 1)
       WHERE (@q = '' OR p.name LIKE @like OR p.sku LIKE @like OR p.brand LIKE @like)
       ORDER BY p.name LIMIT 80`,
    )
    .all({ q, like: `%${q.replace(/[%_]/g, "")}%` }) as { id: number; name: string; sku: string; enabled: number; price: number; qty: number }[];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="display text-4xl">Products</h1>
        <div className="flex gap-2 text-sm font-semibold">
          <a href="/admin/products/export">CSV</a>
          <a href="/admin/products/export?format=xlsx">Excel</a>
          {can(user.role, "cities.manage") ? <Link href="/admin/products/new">New</Link> : null}
        </div>
      </div>
      {ok ? <p className="text-sm">{ok}</p> : null}
      <form className="flex gap-2">
        <input name="q" defaultValue={q} placeholder="Search catalog" className="h-11 flex-1 rounded-lg border border-line px-3" />
        <button className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Search</button>
      </form>
      {can(user.role, "cities.manage") ? (
        <form action={importCatalog} className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-white p-3 text-sm">
          <input type="file" name="file" accept=".csv,.xlsx" required className="text-sm" />
          <button className="h-11 rounded-lg bg-amber px-3 font-semibold text-navy">Import</button>
          <span className="text-steel">Columns: sku, name, category, price, compare_price, summary, details, brand, size, grade, image_urls, in_stock, qty, gst_rate, weight_grams, faqs, enabled</span>
        </form>
      ) : null}
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b border-line"><th className="p-2">Item</th><th>SKU</th><th>Price</th><th>Qty</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-line">
                <td className="p-2"><Link href={`/admin/products/${row.id}`} className="font-semibold">{row.name}</Link>{row.enabled ? "" : " · hidden"}</td>
                <td>{row.sku}</td>
                <td>{formatInr(row.price)}</td>
                <td>{row.qty}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
