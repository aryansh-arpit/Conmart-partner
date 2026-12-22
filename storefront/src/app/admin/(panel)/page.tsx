import Link from "next/link";
import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { resolveAdminScope } from "@/lib/admin-scope";
import { loadDashboard } from "@/lib/admin-phase1";
import { requireStaff } from "@/lib/auth";
import { adminHref } from "@/lib/admin-phase1";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr } from "@/lib/money";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ city?: string; store?: string; range?: string; from?: string; to?: string; error?: string; notice?: string; ok?: string }> }) {
  const user = await requireStaff("dashboard");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const scope = await resolveAdminScope(query);
  const cityId = user.storeId ? 0 : scope.cityId;
  const storeId = user.storeId || scope.storeId;
  const data = loadDashboard({ preset: query.range || "today", from: query.from || "", to: query.to || "", cityId, storeId });
  const keep = { city: cityId, store: storeId, range: data.preset, from: data.from, to: data.to };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display text-3xl font-semibold sm:text-4xl"><Tx k="admin_dash" /></h1>
          <p className="text-sm text-steel">{t(lang, "admin_range_to", { from: data.from, to: data.to })}</p>
        </div>
        <form className="flex flex-wrap gap-2">
          <input type="hidden" name="city" value={cityId} />
          <input type="hidden" name="store" value={storeId} />
          <select name="range" defaultValue={data.preset} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
            <option value="today">{t(lang, "admin_today")}</option>
            <option value="7">{t(lang, "admin_7d")}</option>
            <option value="30">{t(lang, "admin_30d")}</option>
            <option value="custom">{t(lang, "admin_custom")}</option>
          </select>
          <input type="date" name="from" defaultValue={data.from} className="h-11 rounded-lg border border-line px-2 text-base" aria-label={t(lang, "admin_from")} />
          <input type="date" name="to" defaultValue={data.to} className="h-11 rounded-lg border border-line px-2 text-base" aria-label={t(lang, "admin_to")} />
          <button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_apply" /></button>
        </form>
      </div>
      {query.error ? <p className="text-sm text-bad">{adminFlash(lang, query.error)}</p> : null}
      {query.notice || query.ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{adminFlash(lang, query.notice || query.ok)}</p> : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card lang={lang} label="admin_sales" value={formatInr(data.current.sales)} change={data.change.sales} href={adminHref("/admin/orders", keep)} />
        <Card lang={lang} label="admin_orders" value={String(data.current.orders)} change={data.change.orders} href={adminHref("/admin/orders", keep)} />
        <Card lang={lang} label="admin_aov" value={formatInr(data.current.aov)} change={data.change.aov} />
        <Card lang={lang} label="admin_open_orders" value={String(data.openOrders)} href={adminHref("/admin/orders", { city: cityId, store: storeId })} />
        <Card lang={lang} label="admin_cancelled" value={String(data.current.cancelled)} change={data.change.cancelled} href={adminHref("/admin/orders", { ...keep, status: "cancelled" })} />
        <Card lang={lang} label="admin_new_customers" value={String(data.current.customers)} change={data.change.customers} href="/admin/customers" />
        <Card lang={lang} label="admin_cod_online" value={`${data.current.codOrders} / ${data.current.onlineOrders}`} hint={t(lang, "admin_cod_hint", { cod: formatInr(data.current.codSales), online: formatInr(data.current.onlineSales) })} />
        <Card lang={lang} label="admin_low_stock" value={`${data.lowStock} / ${data.outOfStock}`} href={adminHref("/admin/products", { city: cityId, store: storeId, stock: "low" })} hint={t(lang, "admin_low_hint")} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Link href={adminHref("/admin/products", { city: cityId, store: storeId, stock: "out" })} className="rounded-2xl border border-line bg-white p-3 text-sm font-medium text-navy">{t(lang, "admin_oos_n", { n: data.outOfStock })}</Link>
        <Link href={adminHref("/admin/orders", { city: cityId, store: storeId, status: "cancelled" })} className="rounded-2xl border border-line bg-white p-3 text-sm font-medium text-navy">{t(lang, "admin_cancelled_range", { n: data.current.cancelled })}</Link>
      </div>
      <Chart lang={lang} title="admin_sales" series={data.trend.map((point) => point.sales)} labels={data.trend.map((point) => point.day)} format={formatInr} />
      <Chart lang={lang} title="admin_orders" series={data.trend.map((point) => point.orders)} labels={data.trend.map((point) => point.day)} format={(value) => String(value)} />
      <div className="grid min-w-0 gap-3 lg:grid-cols-3">
        <Rank lang={lang} title="admin_top_products" rows={data.topProducts.map((row) => ({ label: row.name, value: formatInr(row.sales), hint: t(lang, "admin_sold", { n: row.qty }) }))} />
        <Rank lang={lang} title="admin_top_categories" rows={data.topCategories.map((row) => ({ label: row.name, value: formatInr(row.sales), hint: t(lang, "admin_sold", { n: row.qty }) }))} />
        <Rank lang={lang} title="admin_cities_rank" rows={data.cities.map((row) => ({ label: row.name, value: formatInr(row.sales), hint: t(lang, "admin_n_orders", { n: row.orders }) }))} />
      </div>
    </div>
  );
}

function changeText(lang: Lang, change: number | null | undefined) {
  if (change == null) return t(lang, "admin_change_new");
  if (change === 0) return "0%";
  return `${change > 0 ? "+" : ""}${change}%`;
}

function Card({ lang, label, value, change, href, hint }: { lang: Lang; label: MessageKey; value: string; change?: number | null; href?: string; hint?: string }) {
  const body = (
    <>
      <p className="text-xs text-steel"><Tx k={label} /></p>
      <p className="mt-1 text-xl font-semibold">{value}</p>
      {change !== undefined ? <p className="text-xs text-steel">{change == null ? changeText(lang, change) : <>{changeText(lang, change)} <Tx k="admin_vs_prev" /></>}</p> : null}
      {hint ? <p className="mt-1 text-xs text-steel">{hint}</p> : null}
    </>
  );
  if (!href) return <div className="rounded-2xl border border-line bg-white p-3">{body}</div>;
  return <Link href={href} className="rounded-2xl border border-line bg-white p-3">{body}</Link>;
}

function Chart({ lang, title, series, labels, format }: { lang: Lang; title: MessageKey; series: number[]; labels: string[]; format: (value: number) => string }) {
  const max = Math.max(...series, 1);
  const width = 640;
  const height = 160;
  const gap = series.length > 20 ? 2 : 6;
  const bar = Math.max(2, (width - gap * series.length) / Math.max(series.length, 1));
  const heading = t(lang, title);
  return (
    <section className="overflow-x-auto rounded-2xl border border-line bg-white p-3">
      <h2 className="mb-2 font-semibold"><Tx k={title} /></h2>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full min-w-[20rem]" role="img" aria-label={heading}>
        {series.map((value, index) => {
          const barHeight = Math.max(2, Math.round(((height - 28) * value) / max));
          const x = index * (bar + gap);
          return (
            <g key={`${labels[index]}-${index}`} aria-label={`${labels[index]} ${format(value)}`}>
              <rect x={x} y={height - 22 - barHeight} width={bar} height={barHeight} rx="2" fill="#0f6b68" />
              {series.length <= 16 ? <text x={x + bar / 2} y={height - 6} textAnchor="middle" fontSize="9" fill="#6e726f">{labels[index]}</text> : null}
            </g>
          );
        })}
      </svg>
    </section>
  );
}

function Rank({ lang, title, rows }: { lang: Lang; title: MessageKey; rows: { label: string; value: string; hint: string }[] }) {
  const max = Math.max(...rows.map((row) => Number(row.value.replace(/[^\d.]/g, "")) || 0), 1);
  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-line bg-white p-3">
      <h2 className="mb-2 font-semibold"><Tx k={title} /></h2>
      {!rows.length ? <p className="text-sm text-steel"><Tx k="admin_no_sales" /></p> : null}
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.label} className="min-w-0">
            <div className="flex min-w-0 items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0 truncate font-semibold">{row.label}</span>
              <span className="shrink-0">{row.value}</span>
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
