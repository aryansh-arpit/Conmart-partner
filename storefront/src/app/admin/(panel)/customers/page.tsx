import Link from "next/link";
import { Tx } from "@/components/language";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { listCustomers } from "@/lib/phase23-data";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr, formatWhen } from "@/lib/money";
import { displayPhone } from "@/lib/phone";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; city?: string; page?: string }> }) {
  await requireStaff("customers.read");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const cityId = Number(query.city || 0) || 0;
  const page = Number(query.page || 1) || 1;
  const q = query.q || "";
  const { rows, total, pages } = listCustomers({ q, cityId, page });
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const exportQuery = new URLSearchParams({ q, city: String(cityId) });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-4xl font-semibold"><Tx k="admin_nav_customers" /></h1>
        <div className="flex gap-2 text-sm font-medium">
          <Link className="underline" href={`/admin/customers/export?${exportQuery}&format=csv`}><Tx k="admin_csv" /></Link>
          <Link className="underline" href={`/admin/customers/export?${exportQuery}&format=xlsx`}><Tx k="admin_excel" /></Link>
          <Link className="underline" href="/admin/customers/abandoned-carts"><Tx k="admin_abandoned" /></Link>
        </div>
      </div>
      <form className="flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder={t(lang, "admin_cust_search_ph")} className="h-11 min-w-48 flex-1 rounded-lg border border-line px-3" />
        <select name="city" defaultValue={String(cityId)} className="h-11 rounded-lg border border-line px-2">
          <option value="0">{t(lang, "admin_all_cities")}</option>
          {cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
        </select>
        <button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_filter" /></button>
      </form>
      <p className="text-sm text-steel">{t(lang, "admin_customers_n", { n: total })}</p>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[46rem] text-left text-sm">
          <thead><tr className="border-b border-line"><th className="p-2 font-medium"><Tx k="customer" /></th><th className="font-medium"><Tx k="admin_city" /></th><th className="font-medium"><Tx k="admin_orders" /></th><th className="font-medium"><Tx k="admin_ltv" /></th><th className="font-medium"><Tx k="admin_last_order" /></th><th className="font-medium"><Tx k="admin_blocked" /></th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-line">
                <td className="p-2"><Link className="font-semibold underline" href={`/admin/customers/${row.id}`}>{row.name || t(lang, "admin_unnamed")}</Link><p className="text-steel">{row.phone ? displayPhone(row.phone) : t(lang, "admin_no_phone")} · {row.email || t(lang, "admin_no_email")} · {row.gstin || t(lang, "admin_no_gstin")}</p></td>
                <td>{row.city || "—"}</td>
                <td>{row.orders}</td>
                <td>{formatInr(row.ltv)}</td>
                <td>{row.lastOrder ? formatWhen(row.lastOrder, lang) : "—"}</td>
                <td>{row.blocked ? t(lang, "admin_blocked") : t(lang, "admin_active")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex gap-2 text-sm font-medium">
        {page > 1 ? <Link className="underline" href={`/admin/customers?q=${encodeURIComponent(q)}&city=${cityId}&page=${page - 1}`}><Tx k="admin_prev" /></Link> : null}
        <span>{t(lang, "admin_page_of", { page, pages })}</span>
        {page < pages ? <Link className="underline" href={`/admin/customers?q=${encodeURIComponent(q)}&city=${cityId}&page=${page + 1}`}><Tx k="admin_next" /></Link> : null}
      </div>
    </div>
  );
}
