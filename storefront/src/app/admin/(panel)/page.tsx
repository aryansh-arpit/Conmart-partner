import Link from "next/link";
import { setAcceptOrders } from "@/lib/actions/phase2";
import { acceptOrdersLockedOff, ordersAccepted } from "@/lib/accept-orders";
import { requireStaff } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { recentSync } from "@/lib/partner-sync";
import { many, one, sql } from "@/lib/db";
import { formatInr, istDay, startOfIstDay } from "@/lib/money";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ city?: string; store?: string; error?: string; notice?: string }> }) {
  const user = await requireStaff("dashboard");
  const query = await searchParams;
  const cityId = Number(query.city || 0);
  const storeId = Number(query.store || 0);
  const cities = many<{ id: number; name: string }>(sql`SELECT id, name FROM cities ORDER BY name`);
  const stores = many<{ id: number; name: string; cityId: number }>(sql`SELECT id, name, city_id as cityId FROM stores ORDER BY name`);
  const since = startOfIstDay();
  const today = one<{ orders: number; sales: number }>(sql`
    SELECT COUNT(*) as orders, COALESCE(SUM(total_paise),0) as sales FROM orders
    WHERE created_at >= ${since} AND status != 'cancelled' AND COALESCE(is_test, 0) = 0
      AND (${cityId} = 0 OR city_id = ${cityId})
      AND (${storeId} = 0 OR store_id = ${storeId})
  `) || { orders: 0, sales: 0 };
  const days = Array.from({ length: 14 }, (_, index) => {
    const date = new Date(`${istDay()}T12:00:00+05:30`);
    date.setDate(date.getDate() - (13 - index));
    return istDay(date);
  });
  const rows = many<{ createdAt: string; total: number }>(sql`
    SELECT created_at as createdAt, total_paise as total FROM orders
    WHERE status != 'cancelled' AND COALESCE(is_test, 0) = 0 AND created_at >= ${startOfIstDay(days[0])}
      AND (${cityId} = 0 OR city_id = ${cityId})
      AND (${storeId} = 0 OR store_id = ${storeId})
  `);
  const series = days.map((day) => {
    const start = new Date(`${day}T00:00:00+05:30`).getTime();
    const end = start + 24 * 60 * 60 * 1000;
    const matched = rows.filter((row) => {
      const time = new Date(row.createdAt).getTime();
      return time >= start && time < end;
    });
    const sales = matched.reduce((sum, row) => sum + row.total, 0);
    return { day: day.slice(5), orders: matched.length, sales, aov: matched.length ? Math.round(sales / matched.length) : 0 };
  });
  const open = one<{ n: number }>(sql`SELECT COUNT(*) as n FROM orders WHERE status IN ('placed','confirmed','out_for_delivery') AND COALESCE(is_test, 0) = 0`) || { n: 0 };
  const accepting = ordersAccepted();
  const sync = recentSync(3);
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Dashboard</h1>
      {query.error ? <p className="text-sm text-bad">That section is not on your role.</p> : null}
      {query.notice ? <p className="text-sm">{query.notice}</p> : null}
      <section className="rounded-2xl border border-line bg-white p-3">
        <p className="font-semibold">Accept orders: {accepting ? "On" : "Off"}</p>
        <p className="mt-1 text-sm text-steel">Browsing and carts stay available. New orders are blocked while this is off, and no customer SMS, WhatsApp, or email is sent by the rider tools.</p>
        {acceptOrdersLockedOff() ? <p className="mt-1 text-sm text-bad">ACCEPT_ORDERS=false on the server keeps this off.</p> : can(user.role, "settings.manage") ? (
          <form action={setAcceptOrders} className="mt-2">
            <input type="hidden" name="accept" value={accepting ? "false" : "true"} />
            <button className="h-11 rounded-lg bg-amber px-3 font-semibold text-navy">{accepting ? "Stop accepting orders" : "Start accepting orders"}</button>
          </form>
        ) : null}
        <p className="mt-3 text-sm text-steel">Partner sync {sync[0] ? `${sync[0].kind} ${sync[0].direction} · ${sync[0].detail}` : "no payloads yet"}</p>
      </section>
      <form className="flex flex-wrap gap-2">
        <select name="city" defaultValue={query.city || ""} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
          <option value="">All cities</option>
          {cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
        </select>
        <select name="store" defaultValue={query.store || ""} className="h-11 rounded-lg border border-line bg-white px-2 text-base">
          <option value="">All stores</option>
          {stores.filter((store) => !cityId || store.cityId === cityId).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
        </select>
        <button className="h-11 rounded-lg bg-navy px-4 text-sm font-semibold text-white">Filter</button>
      </form>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card label="Today's orders" value={String(today.orders)} />
        <Card label="Today's sales" value={formatInr(today.sales)} />
        <Card label="Today's AOV" value={today.orders ? formatInr(Math.round(today.sales / today.orders)) : "₹0"} />
        <Card label="Open orders" value={String(open.n)} />
      </div>
      <Chart title="Sales" series={series.map((point) => point.sales)} labels={series.map((point) => point.day)} format={formatInr} />
      <Chart title="Orders" series={series.map((point) => point.orders)} labels={series.map((point) => point.day)} format={(value) => String(value)} />
      <Chart title="Average order value" series={series.map((point) => point.aov)} labels={series.map((point) => point.day)} format={formatInr} />
      <Link href="/admin/orders" className="inline-flex h-11 items-center font-semibold text-navy">Open the order board</Link>
    </div>
  );
}

function Card({ label, value }: { label: string; value: string }) {
  return <div className="rounded-2xl border border-line bg-white p-3"><p className="text-xs text-steel">{label}</p><p className="mt-1 text-xl font-semibold">{value}</p></div>;
}

function Chart({ title, series, labels, format }: { title: string; series: number[]; labels: string[]; format: (value: number) => string }) {
  const max = Math.max(...series, 1);
  const width = 640;
  const height = 150;
  const gap = 8;
  const bar = (width - gap * series.length) / series.length;
  return (
    <section className="rounded-2xl border border-line bg-white p-3">
      <h2 className="mb-2 font-semibold">{title}</h2>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label={title}>
        {series.map((value, index) => {
          const barHeight = Math.max(2, Math.round(((height - 24) * value) / max));
          const x = index * (bar + gap);
          return (
            <g key={labels[index]}>
              <rect x={x} y={height - 18 - barHeight} width={bar} height={barHeight} rx="3" fill="#10233f" />
              <text x={x + bar / 2} y={height - 4} textAnchor="middle" fontSize="10" fill="#5d6b80">{labels[index]}</text>
              <title>{format(value)}</title>
            </g>
          );
        })}
      </svg>
    </section>
  );
}
