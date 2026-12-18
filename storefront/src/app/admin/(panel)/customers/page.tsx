import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { listCustomers } from "@/lib/phase23-data";
import { formatInr, formatWhen } from "@/lib/money";
import { displayPhone } from "@/lib/phone";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; city?: string; page?: string }> }) {
  await requireStaff("customers.read");
  const query = await searchParams;
  const cityId = Number(query.city || 0) || 0;
  const page = Number(query.page || 1) || 1;
  const q = query.q || "";
  const { rows, total, pages } = listCustomers({ q, cityId, page });
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const exportQuery = new URLSearchParams({ q, city: String(cityId) });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-4xl">Customers</h1>
        <div className="flex gap-2 text-sm">
          <Link className="underline" href={`/admin/customers/export?${exportQuery}&format=csv`}>CSV</Link>
          <Link className="underline" href={`/admin/customers/export?${exportQuery}&format=xlsx`}>Excel</Link>
          <Link className="underline" href="/admin/customers/abandoned-carts">Abandoned carts</Link>
        </div>
      </div>
      <form className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Phone, name, email, GSTIN" className="h-11 min-w-48 flex-1 rounded-lg border border-line px-3" />
        <select name="city" defaultValue={String(cityId)} className="h-11 rounded-lg border border-line px-2">
          <option value="0">All cities</option>
          {cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
        </select>
        <button className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Filter</button>
      </form>
      <p className="text-sm text-steel">{total} customers</p>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[46rem] text-left text-sm">
          <thead><tr className="border-b border-line"><th className="p-2">Customer</th><th>City</th><th>Orders</th><th>LTV</th><th>Last order</th><th>Blocked</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-line">
                <td className="p-2"><Link className="font-semibold underline" href={`/admin/customers/${row.id}`}>{row.name || "Unnamed"}</Link><p className="text-steel">{row.phone ? displayPhone(row.phone) : "No phone"} · {row.email || "No email"} · {row.gstin || "No GSTIN"}</p></td>
                <td>{row.city || "—"}</td>
                <td>{row.orders}</td>
                <td>{formatInr(row.ltv)}</td>
                <td>{row.lastOrder ? formatWhen(row.lastOrder) : "—"}</td>
                <td>{row.blocked ? "Blocked" : "Active"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex gap-2 text-sm">
        {page > 1 ? <Link className="underline" href={`/admin/customers?q=${encodeURIComponent(q)}&city=${cityId}&page=${page - 1}`}>Previous</Link> : null}
        <span>Page {page} of {pages}</span>
        {page < pages ? <Link className="underline" href={`/admin/customers?q=${encodeURIComponent(q)}&city=${cityId}&page=${page + 1}`}>Next</Link> : null}
      </div>
    </div>
  );
}
