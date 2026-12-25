import Link from "next/link";
import { resolveAdminScope } from "@/lib/admin-scope";
import { loadDashboard } from "@/lib/admin-phase1";
import { requireStaff } from "@/lib/auth";
import { adminHref } from "@/lib/admin-phase1";
import { formatInr } from "@/lib/money";
import { slaOpenCount } from "@/lib/sla/engine";
import { emailStatusLabel } from "@/lib/sla/mailer";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ city?: string; store?: string; range?: string; from?: string; to?: string; error?: string; notice?: string; ok?: string }> }) {
  const user = await requireStaff("dashboard");
  const query = await searchParams;
  const scope = await resolveAdminScope(query);
  const cityId = user.storeId ? 0 : scope.cityId;
  const storeId = user.storeId || scope.storeId;
  const data = loadDashboard({ preset: query.range || "today", from: query.from || "", to: query.to || "", cityId, storeId });
  const keep = { city: cityId, store: storeId, range: data.preset, from: data.from, to: data.to };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display text-3xl sm:text-4xl">Dashboard</h1>
          <p className="text-sm text-steel">{data.from} to {data.to}</p>
        </div>
        <form className="flex flex-wrap gap-2">
          <input type="hidden" name="city" value={cityId} />
          <input type="hidden" name="store" value={storeId} />
          <select name="range" defaultValue={data.preset} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
            <option value="today">Today</option>
            <option value="7">7 Days</option>
            <option value="30">30 Days</option>
            <option value="custom">Custom</option>
          </select>
          <input type="date" name="from" defaultValue={data.from} className="h-11 rounded-lg border border-line px-2 text-base" aria-label="From" />
          <input type="date" name="to" defaultValue={data.to} className="h-11 rounded-lg border border-line px-2 text-base" aria-label="To" />
          <button className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Apply</button>
        </form>
      </div>
      {query.error ? <p className="text-sm text-bad">{query.error === "not-allowed" ? "That section is not on your role." : query.error}</p> : null}
      {slaOpenCount() > 0 ? (
        <Link href="/admin/alerts" className="block rounded-2xl border border-bad bg-white p-3 text-sm font-semibold text-bad">
          {slaOpenCount()} live alert{slaOpenCount() === 1 ? "" : "s"} · stuck orders · {emailStatusLabel()} · Open alerts
        </Link>
      ) : null}
      {query.notice || query.ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{query.notice || query.ok}</p> : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card label="Sales" value={formatInr(data.current.sales)} change={data.change.sales} href={adminHref("/admin/orders", keep)} />
        <Card label="Orders" value={String(data.current.orders)} change={data.change.orders} href={adminHref("/admin/orders", keep)} />
        <Card label="AOV" value={formatInr(data.current.aov)} change={data.change.aov} />
        <Card label="Open orders" value={String(data.openOrders)} href={adminHref("/admin/orders", { city: cityId, store: storeId })} />
        <Card label="Cancelled" value={String(data.current.cancelled)} change={data.change.cancelled} href={adminHref("/admin/orders", { ...keep, status: "cancelled" })} />
        <Card label="New customers" value={String(data.current.customers)} change={data.change.customers} href="/admin/customers" />
        <Card label="COD / Online" value={`${data.current.codOrders} / ${data.current.onlineOrders}`} hint={`${formatInr(data.current.codSales)} COD · ${formatInr(data.current.onlineSales)} online`} />
        <Card label="Low / out of stock" value={`${data.lowStock} / ${data.outOfStock}`} href={adminHref("/admin/products", { city: cityId, store: storeId, stock: "low" })} hint="Low stock links to products. Out of stock is the second number." />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Link href={adminHref("/admin/products", { city: cityId, store: storeId, stock: "out" })} className="rounded-2xl border border-line bg-white p-3 text-sm font-semibold text-navy">Out of stock: {data.outOfStock}</Link>
        <Link href={adminHref("/admin/orders", { city: cityId, store: storeId, status: "cancelled" })} className="rounded-2xl border border-line bg-white p-3 text-sm font-semibold text-navy">Cancelled in this range: {data.current.cancelled}</Link>
      </div>
      <Chart title="Sales" series={data.trend.map((point) => point.sales)} labels={data.trend.map((point) => point.day)} format={formatInr} />
      <Chart title="Orders" series={data.trend.map((point) => point.orders)} labels={data.trend.map((point) => point.day)} format={(value) => String(value)} />
      <div className="grid gap-3 lg:grid-cols-3">
        <Rank title="Top products" rows={data.topProducts.map((row) => ({ label: row.name, value: formatInr(row.sales), hint: `${row.qty} sold` }))} />
        <Rank title="Top categories" rows={data.topCategories.map((row) => ({ label: row.name, value: formatInr(row.sales), hint: `${row.qty} sold` }))} />
        <Rank title="Cities" rows={data.cities.map((row) => ({ label: row.name, value: formatInr(row.sales), hint: `${row.orders} orders` }))} />
      </div>
    </div>
  );
}

function changeText(change: number | null | undefined) {
  if (change == null) return "New";
  if (change === 0) return "0%";
  return `${change > 0 ? "+" : ""}${change}%`;
}

function Card({ label, value, change, href, hint }: { label: string; value: string; change?: number | null; href?: string; hint?: string }) {
  const body = (
    <>
      <p className="text-xs text-steel">{label}</p>
      <p className="mt-1 text-xl font-semibold">{value}</p>
      {change !== undefined ? <p className="text-xs text-steel">{changeText(change)} vs previous</p> : null}
      {hint ? <p className="mt-1 text-xs text-steel">{hint}</p> : null}
    </>
  );
  if (!href) return <div className="rounded-2xl border border-line bg-white p-3">{body}</div>;
  return <Link href={href} className="rounded-2xl border border-line bg-white p-3">{body}</Link>;
}

function Chart({ title, series, labels, format }: { title: string; series: number[]; labels: string[]; format: (value: number) => string }) {
  const max = Math.max(...series, 1);
  const width = 640;
  const height = 160;
  const gap = series.length > 20 ? 2 : 6;
  const bar = Math.max(2, (width - gap * series.length) / Math.max(series.length, 1));
  return (
    <section className="overflow-x-auto rounded-2xl border border-line bg-white p-3">
      <h2 className="mb-2 font-semibold">{title}</h2>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full min-w-[20rem]" role="img" aria-label={title}>
        {series.map((value, index) => {
          const barHeight = Math.max(2, Math.round(((height - 28) * value) / max));
          const x = index * (bar + gap);
          return (
            <g key={`${labels[index]}-${index}`}>
              <rect x={x} y={height - 22 - barHeight} width={bar} height={barHeight} rx="2" fill="#0f6b68" />
              {series.length <= 16 ? <text x={x + bar / 2} y={height - 6} textAnchor="middle" fontSize="9" fill="#6e726f">{labels[index]}</text> : null}
              <title>{labels[index]} {format(value)}</title>
            </g>
          );
        })}
      </svg>
    </section>
  );
}

function Rank({ title, rows }: { title: string; rows: { label: string; value: string; hint: string }[] }) {
  const max = Math.max(...rows.map((row) => Number(row.value.replace(/[^\d.]/g, "")) || 0), 1);
  return (
    <section className="rounded-2xl border border-line bg-white p-3">
      <h2 className="mb-2 font-semibold">{title}</h2>
      {!rows.length ? <p className="text-sm text-steel">No sales in this range.</p> : null}
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.label}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate font-semibold">{row.label}</span>
              <span>{row.value}</span>
            </div>
            <p className="text-xs text-steel">{row.hint}</p>
            <div className="mt-1 h-1.5 rounded-full bg-paper">
              <div className="h-1.5 rounded-full bg-navy" style={{ width: `${Math.max(6, Math.round(((Number(row.value.replace(/[^\d.]/g, "")) || 0) / max) * 100))}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
