import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { gstReport, salesReport } from "@/lib/phase23-data";
import { financeReport } from "@/lib/finance-reports";
import { cancellationReport } from "@/lib/order-cancel-flow";
import { listReturnCasesAdmin } from "@/lib/guided-return";
import { formatInr, formatWhen } from "@/lib/money";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; city?: string; store?: string; payment?: string; reason?: string }> }) {
  await requireStaff("finance.read");
  const query = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const from = query.from || today;
  const to = query.to || today;
  const cityId = Number(query.city || 0) || 0;
  const storeId = Number(query.store || 0) || 0;
  const payment = query.payment || "";
  const reason = query.reason || "";
  const cancellations = cancellationReport({ from, to, reasonCode: reason });
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const stores = getSqlite().prepare("SELECT id, name FROM stores ORDER BY name").all() as { id: number; name: string }[];
  const sales = salesReport({ from, to, cityId, storeId, payment });
  const gst = gstReport({ from, to, cityId, storeId });
  const finance = financeReport({ from, to, cityId, storeId });
  const params = new URLSearchParams({ from, to, city: String(cityId), store: String(storeId), payment });
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Reports</h1>
      <p className="text-sm text-steel">Read-only. This page writes nothing. <Link className="underline" href="/admin/reports/reconciliation">Daily reconciliation</Link></p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <p className="rounded-2xl border border-line bg-white p-3 text-sm"><span className="block text-steel">Ordered GMV</span><span className="font-extrabold">{formatInr(finance.orderedGmvPaise)}</span></p>
        <p className="rounded-2xl border border-line bg-white p-3 text-sm"><span className="block text-steel">Delivered</span><span className="font-extrabold">{formatInr(finance.deliveredPaise)}</span></p>
        <p className="rounded-2xl border border-line bg-white p-3 text-sm"><span className="block text-steel">COD collected / deposited / pending</span><span className="font-extrabold">{formatInr(finance.codCollectedPaise)} / {formatInr(finance.codDepositedPaise)} / {formatInr(finance.codPendingPaise)}</span></p>
        <p className="rounded-2xl border border-line bg-white p-3 text-sm"><span className="block text-steel">Mismatches / refunds</span><span className="font-extrabold">{finance.mismatchCount} / {formatInr(finance.refundPaise)}</span></p>
        <p className="rounded-2xl border border-line bg-white p-3 text-sm"><span className="block text-steel">Delivery fees waived</span><span className="font-extrabold">{formatInr(finance.waivedPaise)} · {finance.waivedCount} orders</span></p>
        <p className="rounded-2xl border border-line bg-white p-3 text-sm"><span className="block text-steel">Original delivery fees</span><span className="font-extrabold">{formatInr(finance.originalDeliveryPaise)}</span></p>
      </div>
      <form className="grid gap-2 md:grid-cols-6">
        <input type="date" name="from" defaultValue={from} className="h-11 rounded-lg border border-line px-2" />
        <input type="date" name="to" defaultValue={to} className="h-11 rounded-lg border border-line px-2" />
        <select name="city" defaultValue={String(cityId)} className="h-11 rounded-lg border border-line px-2"><option value="0">All cities</option>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
        <select name="store" defaultValue={String(storeId)} className="h-11 rounded-lg border border-line px-2"><option value="0">All stores</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
        <select name="payment" defaultValue={payment} className="h-11 rounded-lg border border-line px-2"><option value="">All payments</option><option value="cod">COD</option><option value="razorpay">Razorpay</option><option value="khata">Khata</option><option value="upi">UPI</option></select>
        <select name="reason" defaultValue={reason} className="h-11 rounded-lg border border-line px-2">
          <option value="">All cancel reasons</option>
          <option value="late">Late ho gaya</option>
          <option value="wrong_item">Galat item/quantity</option>
          <option value="plan_change">Plan change</option>
          <option value="cheaper">Sasta mil gaya</option>
          <option value="wrong_address">Address galat</option>
          <option value="wrong_material">Galat material</option>
          <option value="wrong_location">Location galat</option>
          <option value="other">Other</option>
        </select>
        <button className="h-11 rounded-lg bg-navy text-sm text-white">Run</button>
      </form>
      <section className="space-y-2" data-testid="cancel-reason-report">
        <h2 className="text-xl font-extrabold">Cancellations by reason</h2>
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[28rem] text-left text-sm">
            <thead><tr className="border-b border-line"><th className="p-2">Reason</th><th>Count</th></tr></thead>
            <tbody>
              {cancellations.rows.map((row) => <tr key={row.reasonCode} className="border-b border-line"><td className="p-2">{row.reasonCode}</td><td>{row.count}</td></tr>)}
            </tbody>
          </table>
        </div>
        <ul className="rounded-2xl border border-line bg-white p-3 text-sm">
          {cancellations.orders.map((row) => <li key={row.id}>{row.number} · {row.reasonCode || "unknown"}{row.reasonText ? ` · ${row.reasonText}` : ""}</li>)}
        </ul>
      </section>
      <section className="space-y-2" data-testid="return-case-report">
        <h2 className="text-xl font-extrabold">Return and exchange cases</h2>
        <ul className="rounded-2xl border border-line bg-white p-3 text-sm">
          {listReturnCasesAdmin().map((row) => (
            <li key={String(row.id)}>{String(row.orderNumber)} · {String(row.kind)} · {String(row.reasonCode)} · window {String(row.windowHours)}h · {row.withinWindow ? "inside" : "outside"} · QC {String(row.qcStatus)}{row.photoUrl ? " · photo" : ""}{row.exchangeOrderId ? ` · exchange #${String(row.exchangeOrderId)}` : ""} · delivered {String(row.deliveredAt || "")}</li>
          ))}
        </ul>
      </section>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold">Sales · {formatInr(sales.total)}</h2>
          <div className="flex gap-3 text-sm"><Link className="underline" href={`/admin/reports/export?${params}&kind=sales&format=csv`}>CSV</Link><Link className="underline" href={`/admin/reports/export?${params}&kind=sales&format=xlsx`}>Excel</Link></div>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead><tr className="border-b border-line"><th className="p-2">Order</th><th>When</th><th>City</th><th>Store</th><th>Payment</th><th>Total</th></tr></thead>
            <tbody>
              {sales.rows.map((row) => <tr key={row.number} className="border-b border-line"><td className="p-2">{row.number}</td><td>{formatWhen(row.createdAt)}</td><td>{row.city}</td><td>{row.store || "—"}</td><td>{row.payment}</td><td>{formatInr(row.total)}</td></tr>)}
            </tbody>
          </table>
        </div>
      </section>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold">GST tax summary</h2>
          <div className="flex gap-3 text-sm"><Link className="underline" href={`/admin/reports/export?${params}&kind=gst&format=csv`}>CSV</Link><Link className="underline" href={`/admin/reports/export?${params}&kind=gst&format=xlsx`}>Excel</Link></div>
        </div>
        <GstTable title="HSN" rows={gst.byHsn} />
        <GstTable title="Rate" rows={gst.byRate} />
      </section>
    </div>
  );
}

function GstTable({ title, rows }: { title: string; rows: { key: string; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalTaxPaise: number }[] }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-white">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <thead><tr className="border-b border-line"><th className="p-2">{title}</th><th>Taxable</th><th>CGST</th><th>SGST</th><th>IGST</th><th>Tax</th></tr></thead>
        <tbody>
          {rows.map((row) => <tr key={row.key} className="border-b border-line"><td className="p-2">{title === "Rate" ? `${Number(row.key) / 100}%` : row.key}</td><td>{formatInr(row.taxablePaise)}</td><td>{formatInr(row.cgstPaise)}</td><td>{formatInr(row.sgstPaise)}</td><td>{formatInr(row.igstPaise)}</td><td>{formatInr(row.totalTaxPaise)}</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}
