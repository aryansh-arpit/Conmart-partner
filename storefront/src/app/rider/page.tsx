import { cookies } from "next/headers";
import { LanguageSwitch, Tx } from "@/components/language";
import { riderAdvance, riderPinLogin, riderPinLogout, riderPod, riderShift } from "@/lib/actions/rider";
import { riderStatus } from "@/lib/actions/admin";
import { otpDevMode } from "@/lib/auth";
import { showDemoCredentials } from "@/lib/demo-credentials";
import { currentStaff } from "@/lib/auth";
import { RiderDemoCredentials } from "@/components/rider-demo";
import { RiderLocate } from "@/components/rider-tools";
import { bootstrap } from "@/lib/bootstrap";
import { getSqlite } from "@/lib/db";
import { listRiderJobs } from "@/lib/delivery";
import { VEHICLE_LABELS, VEHICLES, formatKg } from "@/lib/fleet";
import { riderFromToken } from "@/lib/rider-auth";
import { formatInr } from "@/lib/money";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";
import { translateFlash } from "@/lib/i18n/flash";

export const dynamic = "force-dynamic";

const inputClass = "h-12 w-full rounded-xl border border-line px-3 text-base";

export default async function RiderPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  bootstrap();
  const query = await searchParams;
  const lang = await readStaffLang("rider");
  const jar = await cookies();
  const rider = riderFromToken(jar.get("cm_rider")?.value || "");
  const dev = otpDevMode();
  const staff = await currentStaff();
  const errorText = query.error === "1" ? t(lang, "rider_bad_login") : query.error === "rate" ? t(lang, "rider_rate") : query.error ? translateFlash(lang, query.error) : "";
  return (
    <main className="mx-auto min-h-dvh max-w-lg bg-paper px-4 py-4 text-base">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium tracking-wide text-navy">CONMART</p>
          <h1 className="text-2xl font-semibold"><Tx k="rider_title" /></h1>
        </div>
        <LanguageSwitch compact />
      </div>
      {query.ok ? <p className="mt-2 text-base">{translateFlash(lang, query.ok)}</p> : null}
      {errorText ? <p className="mt-2 text-base text-bad">{errorText}</p> : null}
      {rider ? <Home riderId={rider.id} dev={dev} lang={lang} /> : <Login />}
      {staff?.role === "rider" ? <Legacy staffId={staff.id} name={staff.name} lang={lang} /> : null}
    </main>
  );
}

function Login() {
  return (
    <div className="mt-4 space-y-4">
      <form action={riderPinLogin} className="cm-card space-y-3 p-4">
        <label className="block text-base font-medium"><Tx k="rider_mobile" />
          <input name="phone" required inputMode="tel" autoComplete="tel" className={`mt-1 ${inputClass}`} />
        </label>
        <label className="block text-base font-medium"><Tx k="rider_pin" />
          <input name="pin" required inputMode="numeric" autoComplete="current-password" className={`mt-1 ${inputClass}`} />
        </label>
        <button className="h-12 w-full rounded-xl bg-navy text-base font-medium text-white"><Tx k="rider_login" /></button>
      </form>
      {showDemoCredentials() ? <RiderDemoCredentials /> : null}
    </div>
  );
}

function Home({ riderId, dev, lang }: { riderId: number; dev: boolean; lang: import("@/lib/i18n").Lang }) {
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
  const nextKey: Record<string, "rider_accept" | "rider_at_wh" | "rider_picked" | "rider_ofd"> = { ASSIGNED: "rider_accept", ACCEPTED: "rider_at_wh", AT_WAREHOUSE: "rider_picked", PICKED_UP: "rider_ofd" };
  return (
    <div className="mt-4 space-y-4">
      <div className="flex items-center justify-between">
        <p className="font-medium">{rider.name}</p>
        <form action={riderPinLogout}><button className="h-11 rounded-xl border border-line px-3 text-base"><Tx k="rider_logout" /></button></form>
      </div>
      <form action={riderShift} className="cm-card space-y-2 p-3">
        <input type="hidden" name="online" value={rider.online ? "0" : "1"} />
        <button className={`h-12 w-full rounded-xl text-base font-medium text-white ${rider.online ? "bg-navy" : "bg-coral"}`}><Tx k={rider.online ? "rider_online" : "rider_go_online"} /></button>
      </form>
      <form action={riderShift} className="cm-card space-y-2 p-3">
        <input type="hidden" name="online" value={rider.online ? "1" : "0"} />
        <label className="block text-base font-medium"><Tx k="rider_city" />
          <select name="cityId" defaultValue={String(rider.cityId || "")} className={`mt-1 ${inputClass}`}>
            {cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
          </select>
        </label>
        <label className="block text-base font-medium"><Tx k="rider_home_wh" />
          <select name="warehouseId" defaultValue={String(rider.warehouseId || "")} className={`mt-1 ${inputClass}`}>
            <option value=""><Tx k="rider_none" /></option>
            {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
          </select>
        </label>
        <label className="block text-base font-medium"><Tx k="rider_vehicle" />
          <select name="vehicleType" defaultValue={rider.vehicleType} className={`mt-1 ${inputClass}`}>
            {VEHICLES.map((vehicle) => <option key={vehicle} value={vehicle}>{VEHICLE_LABELS[vehicle]}</option>)}
          </select>
        </label>
        <label className="block text-base font-medium"><Tx k="rider_max_load" />
          <input name="maxLoadKg" defaultValue={rider.maxLoadKg} inputMode="numeric" className={`mt-1 ${inputClass}`} />
        </label>
        <button className="h-12 w-full rounded-xl bg-navy text-base font-medium text-white"><Tx k="rider_save_shift" /></button>
      </form>
      <RiderLocate dev={dev} lat={rider.lat ?? 0} lon={rider.lon ?? 0} />
      {rider.ping ? <p className="text-sm text-steel"><Tx k="rider_last_ping" vars={{ when: rider.ping }} /></p> : null}
      <h2 className="text-lg font-semibold"><Tx k="rider_jobs" /></h2>
      {!jobs.length ? <p className="text-base text-steel"><Tx k="rider_no_jobs" /></p> : null}
      {jobs.map((job) => (
        <article key={job.id} className="cm-card space-y-2 p-3">
          <p className="font-semibold">{job.number}</p>
          <p className="text-base">{job.deliveryStatus.replaceAll("_", " ")} · {formatKg(job.loadGrams)} · needs {job.vehicleClass.replaceAll("_", " ")}</p>
          <p className={`text-base font-medium ${job.fits ? "text-navy" : "text-coral"}`}>{job.fits ? <Tx k="rider_fits" /> : <Tx k="rider_over" />}</p>
          <p className="text-base"><Tx k="rider_pickup" vars={{ name: job.pickupName, address: job.pickupAddress }} /></p>
          <p className="text-base"><Tx k="rider_drop" vars={{ name: job.customerName, address: job.dropAddress }} /></p>
          <a className="text-base font-medium text-navy" href={`tel:${job.phone}`}>{job.phone}</a>
          <ul className="text-base">{job.items.map((item) => <li key={item.name}>{item.qty} × {item.name}</li>)}</ul>
          {nextStatus[job.deliveryStatus] ? (
            <form action={riderAdvance}>
              <input type="hidden" name="orderId" value={job.id} />
              <input type="hidden" name="status" value={nextStatus[job.deliveryStatus]} />
              <button className="h-12 w-full rounded-xl bg-coral text-base font-medium text-white"><Tx k={nextKey[job.deliveryStatus]} /></button>
            </form>
          ) : null}
          {job.deliveryStatus === "OUT_FOR_DELIVERY" ? (
            <form action={riderPod} className="space-y-2">
              <input type="hidden" name="orderId" value={job.id} />
              <input name="photo" type="file" accept="image/*" capture="environment" required className="text-base" />
              <input name="otp" inputMode="numeric" placeholder={t(lang, "rider_otp")} required className={inputClass} />
              <input name="recipient" placeholder={t(lang, "rider_recipient")} required className={inputClass} />
              <input name="note" placeholder={t(lang, "rider_note")} className={inputClass} />
              <button className="h-12 w-full rounded-xl bg-navy text-base font-medium text-white"><Tx k="rider_confirm" /></button>
            </form>
          ) : null}
          {job.deliveryStatus !== "DELIVERED" ? (
            <form action={riderAdvance} className="space-y-2">
              <input type="hidden" name="orderId" value={job.id} />
              <input type="hidden" name="status" value="FAILED" />
              <select name="reason" className={inputClass} defaultValue="Customer unavailable">
                <option value="Customer unavailable">{t(lang, "rider_fail_unavailable")}</option>
                <option value="Wrong address">{t(lang, "rider_fail_address")}</option>
                <option value="Vehicle breakdown">{t(lang, "rider_fail_vehicle")}</option>
                <option value="Refused delivery">{t(lang, "rider_fail_refused")}</option>
                <option value="Damaged goods">{t(lang, "rider_fail_damaged")}</option>
              </select>
              <button className="h-12 w-full rounded-xl border border-line text-base font-medium"><Tx k="rider_fail" /></button>
            </form>
          ) : null}
        </article>
      ))}
    </div>
  );
}

function Legacy({ staffId, name, lang }: { staffId: number; name: string; lang: import("@/lib/i18n").Lang }) {
  const rows = getSqlite().prepare(
    `SELECT id, number, status, total_paise as total FROM orders WHERE rider_id = ? AND status IN ('confirmed','out_for_delivery') ORDER BY id`,
  ).all(staffId) as { id: number; number: string; status: string; total: number }[];
  if (!rows.length) return null;
  return (
    <section className="mt-8 space-y-2">
      <h2 className="font-semibold">{t(lang, "rider_legacy", { name })}</h2>
      {rows.map((order) => (
        <form key={order.id} action={riderStatus} className="cm-card p-3">
          <input type="hidden" name="id" value={order.id} />
          <input type="hidden" name="status" value={order.status === "confirmed" ? "out_for_delivery" : "delivered"} />
          <p className="font-semibold">{order.number} · {formatInr(order.total)}</p>
          <button className="mt-2 h-12 w-full rounded-xl bg-navy font-medium text-white">{order.status === "confirmed" ? t(lang, "rider_ofd") : t(lang, "rider_delivered")}</button>
        </form>
      ))}
    </section>
  );
}
