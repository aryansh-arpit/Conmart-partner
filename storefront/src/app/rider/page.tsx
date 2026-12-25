import { cookies } from "next/headers";
import { riderPinLogin, riderPinLogout, riderShift } from "@/lib/actions/rider";
import { riderStatus } from "@/lib/actions/admin";
import { otpDevMode } from "@/lib/auth";
import { showDemoCredentials } from "@/lib/demo-credentials";
import { currentStaff } from "@/lib/auth";
import { RiderDemoCredentials } from "@/components/rider-demo";
import { RiderAssignedJobs } from "@/components/rider-jobs";
import { RiderJobsRefresh } from "@/components/rider-jobs-refresh";
import { RiderLocate } from "@/components/rider-tools";
import { OrderHooter } from "@/components/order-hooter";
import { bootstrap } from "@/lib/bootstrap";
import { getSqlite } from "@/lib/db";
import { listRiderJobs } from "@/lib/delivery";
import { riderFromToken } from "@/lib/rider-auth";
import { formatInr } from "@/lib/money";
import { listSlaAlerts } from "@/lib/sla/engine";

export const dynamic = "force-dynamic";

const inputClass = "h-12 w-full rounded-xl border border-line px-3 text-base";

export default async function RiderPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  bootstrap();
  const query = await searchParams;
  const jar = await cookies();
  const rider = riderFromToken(jar.get("cm_rider")?.value || "");
  const dev = otpDevMode();
  const staff = await currentStaff();
  return (
    <main className="mx-auto min-h-dvh max-w-lg bg-paper px-4 py-4">
      <p className="text-sm font-extrabold tracking-wide text-navy">CONMART</p>
      <h1 className="display text-4xl">Rider</h1>
      {query.ok ? <p className="mt-2 text-sm">{query.ok}</p> : null}
      {query.error ? <p className="mt-2 text-sm text-bad">{query.error === "1" ? "Phone or PIN did not match." : query.error === "rate" ? "Too many attempts. Wait a few minutes." : query.error}</p> : null}
      {rider ? (
        <>
          <OrderHooter kind="rider" pollUrl="/api/rider/alerts" openHref="/rider" />
          <Home riderId={rider.id} dev={dev} />
        </>
      ) : (
        <Login />
      )}
      {staff?.role === "rider" ? <Legacy staffId={staff.id} name={staff.name} /> : null}
    </main>
  );
}

function Login() {
  return (
    <div className="mt-4 space-y-4">
      <form action={riderPinLogin} className="space-y-3 rounded-2xl border border-line bg-white p-4">
        <label className="block text-sm font-semibold">Mobile
          <input name="phone" required inputMode="tel" autoComplete="tel" className={`mt-1 ${inputClass}`} />
        </label>
        <label className="block text-sm font-semibold">PIN
          <input name="pin" required inputMode="numeric" autoComplete="current-password" className={`mt-1 ${inputClass}`} />
        </label>
        <button className="h-12 w-full rounded-xl bg-coral text-base font-semibold text-white">Log in</button>
      </form>
      {showDemoCredentials() ? <RiderDemoCredentials /> : null}
    </div>
  );
}

function Home({ riderId, dev }: { riderId: number; dev: boolean }) {
  const sqlite = getSqlite();
  const rider = sqlite.prepare(
    `SELECT r.name, r.vehicle_type as vehicleType, r.max_load_kg as maxLoadKg, r.online, r.city_id as cityId, r.warehouse_id as warehouseId,
            r.last_ping_at as ping, w.lat, w.lon
     FROM riders r LEFT JOIN warehouses w ON w.id = r.warehouse_id WHERE r.id = ?`,
  ).get(riderId) as {
    name: string;
    vehicleType: string;
    maxLoadKg: number;
    online: number;
    cityId: number | null;
    warehouseId: number | null;
    ping: string | null;
    lat: number | null;
    lon: number | null;
  };
  const jobs = listRiderJobs(riderId);
  return (
    <div className="mt-4 space-y-4">
      <div className="flex items-center justify-between">
        <p className="font-semibold">{rider.name}</p>
        <form action={riderPinLogout}><button className="h-11 rounded-xl border border-line px-3 text-sm">Log out</button></form>
      </div>
      <form action={riderShift} className="space-y-2 rounded-2xl border border-line bg-white p-3">
        <input type="hidden" name="online" value={rider.online ? "0" : "1"} />
        <button className={`h-12 w-full rounded-xl text-base font-semibold text-white ${rider.online ? "bg-navy" : "bg-coral"}`}>{rider.online ? "You are online · Go offline" : "Go online"}</button>
      </form>
      <p className="rounded-2xl border border-line bg-white p-3 text-sm text-steel">Vehicle, city, warehouse and load are set by the store. You can only go online or offline.</p>
      <RiderLocate dev={dev} lat={rider.lat ?? 0} lon={rider.lon ?? 0} />
      {rider.ping ? <p className="text-xs text-steel">Last ping {rider.ping}</p> : null}
      <RiderJobsRefresh />
      <RiderAssignedJobs jobs={jobs} />
      {listSlaAlerts({ riderId, roles: ["rider"] }).map((alert) => (
        <article key={alert.id} className="rounded-2xl border border-bad bg-white p-3">
          <p className="font-semibold text-bad">SLA alert · {alert.orderNumber}</p>
          <p className="text-sm">{alert.reason}</p>
          <p className="text-sm text-steel">{alert.stage} · stuck {alert.minutesStuck} min · notified {alert.notifyCount}</p>
        </article>
      ))}
    </div>
  );
}

function Legacy({ staffId, name }: { staffId: number; name: string }) {
  const rows = getSqlite().prepare(
    `SELECT id, number, status, total_paise as total FROM orders WHERE rider_id = ? AND status IN ('confirmed','out_for_delivery') ORDER BY id`,
  ).all(staffId) as { id: number; number: string; status: string; total: number }[];
  if (!rows.length) return null;
  return (
    <section className="mt-8 space-y-2">
      <h2 className="font-semibold">Staff desk drops · {name}</h2>
      {rows.map((order) => (
        <form key={order.id} action={riderStatus} className="rounded-2xl border border-line bg-white p-3">
          <input type="hidden" name="id" value={order.id} />
          <input type="hidden" name="status" value={order.status === "confirmed" ? "out_for_delivery" : "delivered"} />
          <p className="font-semibold">{order.number} · {formatInr(order.total)}</p>
          <button className="mt-2 h-12 w-full rounded-xl bg-navy font-semibold text-white">{order.status === "confirmed" ? "Out for delivery" : "Mark delivered"}</button>
        </form>
      ))}
    </section>
  );
}
