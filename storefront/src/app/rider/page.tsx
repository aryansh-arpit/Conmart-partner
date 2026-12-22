import { cookies } from "next/headers";
import { riderAdvance, riderPinLogin, riderPinLogout, riderPod, riderShift } from "@/lib/actions/rider";
import { riderStatus } from "@/lib/actions/admin";
import { otpDevMode } from "@/lib/auth";
import { showDemoCredentials } from "@/lib/demo-credentials";
import { currentStaff } from "@/lib/auth";
import { RiderDemoCredentials } from "@/components/rider-demo";
import { RiderLocate } from "@/components/rider-tools";
import { HOOTER_TEXT, OrderHooter } from "@/components/order-hooter";
import { riderReject } from "@/lib/actions/rider";
import { bootstrap } from "@/lib/bootstrap";
import { getSqlite } from "@/lib/db";
import { listRiderJobs } from "@/lib/delivery";
import { VEHICLE_LABELS, VEHICLES, formatKg } from "@/lib/fleet";
import { riderFromToken } from "@/lib/rider-auth";
import { formatInr } from "@/lib/money";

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
  const cities = sqlite.prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const warehouses = sqlite.prepare("SELECT id, name, city_id as cityId FROM warehouses WHERE active = 1 ORDER BY name").all() as { id: number; name: string; cityId: number }[];
  const jobs = listRiderJobs(riderId).filter((job) => ["ASSIGNED", "ACCEPTED", "AT_WAREHOUSE", "PICKED_UP", "OUT_FOR_DELIVERY"].includes(job.deliveryStatus));
  const nextStatus: Record<string, string> = { ASSIGNED: "ACCEPTED", ACCEPTED: "AT_WAREHOUSE", AT_WAREHOUSE: "PICKED_UP", PICKED_UP: "OUT_FOR_DELIVERY" };
  const nextLabel: Record<string, string> = { ASSIGNED: "Accept", ACCEPTED: "At warehouse", AT_WAREHOUSE: "Picked up", PICKED_UP: "Out for delivery" };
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
      <form action={riderShift} className="space-y-2 rounded-2xl border border-line bg-white p-3">
        <input type="hidden" name="online" value={rider.online ? "1" : "0"} />
        <label className="block text-sm font-semibold">City
          <select name="cityId" defaultValue={String(rider.cityId || "")} className={`mt-1 ${inputClass}`}>
            {cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Home warehouse
          <select name="warehouseId" defaultValue={String(rider.warehouseId || "")} className={`mt-1 ${inputClass}`}>
            <option value="">None</option>
            {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Vehicle
          <select name="vehicleType" defaultValue={rider.vehicleType} className={`mt-1 ${inputClass}`}>
            {VEHICLES.map((vehicle) => <option key={vehicle} value={vehicle}>{VEHICLE_LABELS[vehicle]}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Max load kg
          <input name="maxLoadKg" defaultValue={rider.maxLoadKg} inputMode="numeric" className={`mt-1 ${inputClass}`} />
        </label>
        <button className="h-12 w-full rounded-xl bg-navy text-base font-semibold text-white">Save shift</button>
      </form>
      <RiderLocate dev={dev} lat={rider.lat ?? 0} lon={rider.lon ?? 0} />
      {rider.ping ? <p className="text-xs text-steel">Last ping {rider.ping}</p> : null}
      <h2 className="text-lg font-extrabold">Assigned orders</h2>
      {!jobs.length ? <p className="text-sm text-steel">No active drops.</p> : null}
      {jobs.map((job) => (
        <article key={job.id} className="space-y-2 rounded-2xl border border-line bg-white p-3">
          <p className="font-semibold">{job.number}</p>
          {job.cancelled ? <p className="text-sm font-medium text-coral">{HOOTER_TEXT.cancelled}</p> : null}
          <p className="text-sm">{job.deliveryStatus.replaceAll("_", " ")} · {formatKg(job.loadGrams)} · needs {job.vehicleClass.replaceAll("_", " ")}</p>
          <p className={`text-sm font-semibold ${job.fits ? "text-navy" : "text-coral"}`}>{job.fits ? "Fits your vehicle" : "Over your vehicle capacity"}</p>
          <p className="text-sm">Pickup {job.pickupName}: {job.pickupAddress}</p>
          <p className="text-sm">Drop {job.customerName}: {job.dropAddress}</p>
          <a className="text-sm font-semibold text-navy" href={`tel:${job.phone}`}>{job.phone}</a>
          <ul className="text-sm">{job.items.map((item) => <li key={item.name}>{item.qty} × {item.name}</li>)}</ul>
          {job.cancelled ? null : job.deliveryStatus === "ASSIGNED" && job.offerExpiresAt ? (
            <p className="text-sm font-semibold">Offer expires {job.offerExpiresAt}</p>
          ) : null}
          {!job.cancelled && nextStatus[job.deliveryStatus] ? (
            <form action={riderAdvance}>
              <input type="hidden" name="orderId" value={job.id} />
              <input type="hidden" name="status" value={nextStatus[job.deliveryStatus]} />
              <button className="h-12 w-full rounded-xl bg-coral text-base font-semibold text-white">{nextLabel[job.deliveryStatus]}</button>
            </form>
          ) : null}
          {!job.cancelled && job.deliveryStatus === "ASSIGNED" ? (
            <form action={riderReject}>
              <input type="hidden" name="orderId" value={job.id} />
              <button className="h-12 w-full rounded-xl border border-line text-base font-semibold">Reject</button>
            </form>
          ) : null}
          {!job.cancelled && job.deliveryStatus === "OUT_FOR_DELIVERY" ? (
            <form action={riderPod} className="space-y-2">
              <input type="hidden" name="orderId" value={job.id} />
              <input name="photo" type="file" accept="image/*" capture="environment" required className="text-sm" />
              <input name="otp" inputMode="numeric" placeholder="4-digit delivery OTP" required className={inputClass} />
              <input name="recipient" placeholder="Recipient name" required className={inputClass} />
              <input name="note" placeholder="Note (optional)" className={inputClass} />
              <button className="h-12 w-full rounded-xl bg-navy text-base font-semibold text-white">Confirm delivery</button>
            </form>
          ) : null}
          {!job.cancelled && job.deliveryStatus !== "DELIVERED" ? (
            <form action={riderAdvance} className="space-y-2">
              <input type="hidden" name="orderId" value={job.id} />
              <input type="hidden" name="status" value="FAILED" />
              <select name="reason" className={inputClass} defaultValue="Customer unavailable">
                <option>Customer unavailable</option>
                <option>Wrong address</option>
                <option>Vehicle breakdown</option>
                <option>Refused delivery</option>
                <option>Damaged goods</option>
              </select>
              <button className="h-12 w-full rounded-xl border border-line text-base font-semibold">Mark failed</button>
            </form>
          ) : null}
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
