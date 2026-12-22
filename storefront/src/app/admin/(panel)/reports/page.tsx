import Link from "next/link";
import { Tx } from "@/components/language";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { gstReport, salesReport } from "@/lib/phase23-data";
import { t, type MessageKey } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr, formatWhen } from "@/lib/money";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; city?: string; store?: string; payment?: string }> }) {
  await requireStaff("finance.read");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const today = new Date().toISOString().slice(0, 10);
  const from = query.from || today;
  const to = query.to || today;
  const cityId = Number(query.city || 0) || 0;
  const storeId = Number(query.store || 0) || 0;
  const payment = query.payment || "";
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const stores = getSqlite().prepare("SELECT id, name FROM stores ORDER BY name").all() as { id: number; name: string }[];
  const sales = salesReport({ from, to, cityId, storeId, payment });
  const gst = gstReport({ from, to, cityId, storeId });
  const params = new URLSearchParams({ from, to, city: String(cityId), store: String(storeId), payment });
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_reports" /></h1>
      <form className="grid gap-2 md:grid-cols-6">
        <input type="date" name="from" defaultValue={from} className="h-11 rounded-lg border border-line px-2" />
        <input type="date" name="to" defaultValue={to} className="h-11 rounded-lg border border-line px-2" />
        <select name="city" defaultValue={String(cityId)} className="h-11 rounded-lg border border-line px-2"><option value="0">{t(lang, "admin_all_cities")}</option>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
        <select name="store" defaultValue={String(storeId)} className="h-11 rounded-lg border border-line px-2"><option value="0">{t(lang, "admin_all_stores")}</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
        <select name="payment" defaultValue={payment} className="h-11 rounded-lg border border-line px-2"><option value="">{t(lang, "admin_all_payments")}</option><option value="cod">COD</option><option value="razorpay">Razorpay</option><option value="khata">Khata</option><option value="upi">UPI</option></select>
        <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_run" /></button>
      </form>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">{t(lang, "admin_sales_total", { total: formatInr(sales.total) })}</h2>
          <div className="flex gap-3 text-sm font-medium"><Link className="underline" href={`/admin/reports/export?${params}&kind=sales&format=csv`}><Tx k="admin_csv" /></Link><Link className="underline" href={`/admin/reports/export?${params}&kind=sales&format=xlsx`}><Tx k="admin_excel" /></Link></div>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead><tr className="border-b border-line"><th className="p-2 font-medium"><Tx k="admin_order" /></th><th className="font-medium"><Tx k="admin_when" /></th><th className="font-medium"><Tx k="admin_city" /></th><th className="font-medium"><Tx k="admin_store" /></th><th className="font-medium"><Tx k="admin_payment" /></th><th className="font-medium"><Tx k="total" /></th></tr></thead>
            <tbody>
              {sales.rows.map((row) => <tr key={row.number} className="border-b border-line"><td className="p-2">{row.number}</td><td>{formatWhen(row.createdAt, lang)}</td><td>{row.city}</td><td>{row.store || "—"}</td><td>{row.payment}</td><td>{formatInr(row.total)}</td></tr>)}
            </tbody>
          </table>
        </div>
      </section>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold"><Tx k="admin_gst_summary" /></h2>
          <div className="flex gap-3 text-sm font-medium"><Link className="underline" href={`/admin/reports/export?${params}&kind=gst&format=csv`}><Tx k="admin_csv" /></Link><Link className="underline" href={`/admin/reports/export?${params}&kind=gst&format=xlsx`}><Tx k="admin_excel" /></Link></div>
        </div>
        <GstTable title="admin_hsn" rows={gst.byHsn} />
        <GstTable title="admin_rate" rate rows={gst.byRate} />
      </section>
    </div>
  );
}

function GstTable({ title, rows, rate }: { title: MessageKey; rows: { key: string; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalTaxPaise: number }[]; rate?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-white">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <thead><tr className="border-b border-line"><th className="p-2 font-medium"><Tx k={title} /></th><th className="font-medium"><Tx k="admin_taxable" /></th><th className="font-medium"><Tx k="admin_cgst" /></th><th className="font-medium"><Tx k="admin_sgst" /></th><th className="font-medium"><Tx k="admin_igst" /></th><th className="font-medium"><Tx k="admin_tax" /></th></tr></thead>
        <tbody>
          {rows.map((row) => <tr key={row.key} className="border-b border-line"><td className="p-2">{rate ? `${Number(row.key) / 100}%` : row.key}</td><td>{formatInr(row.taxablePaise)}</td><td>{formatInr(row.cgstPaise)}</td><td>{formatInr(row.sgstPaise)}</td><td>{formatInr(row.igstPaise)}</td><td>{formatInr(row.totalTaxPaise)}</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}
