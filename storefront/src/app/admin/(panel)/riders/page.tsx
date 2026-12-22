import { Tx } from "@/components/language";
import { TestTag } from "@/components/test-tag";
import { adminFlash, adminVehicle } from "@/components/admin-ui";
import { payRider, saveRider } from "@/lib/actions/admin";
import { deleteDeliveryRider, saveDeliveryRider } from "@/lib/actions/phase2";
import { otpDevMode } from "@/lib/auth";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { VEHICLES } from "@/lib/fleet";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr, formatWhen } from "@/lib/money";
import { completedDeliveries, devPinHint } from "@/lib/rider-auth";

const field = "h-11 rounded-lg border border-line px-2";

export default async function RidersPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("riders.manage");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const sqlite = getSqlite();
  const dev = otpDevMode();
  const cities = sqlite.prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const warehouses = sqlite.prepare("SELECT id, name, city_id as cityId FROM warehouses ORDER BY name").all() as { id: number; name: string; cityId: number }[];
  const partners = sqlite.prepare("SELECT * FROM riders ORDER BY name").all() as Record<string, string | number | null>[];
  const stores = sqlite.prepare("SELECT id, name FROM stores").all() as { id: number; name: string }[];
  const staffRiders = sqlite.prepare("SELECT * FROM staff WHERE role = 'rider' ORDER BY name").all() as Record<string, string | number | null>[];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-4xl font-semibold"><Tx k="admin_nav_riders" /></h1>
        <a className="text-sm font-medium underline" href="/admin/riders/settlements"><Tx k="admin_cod_payouts" /></a>
      </div>
      {query.ok ? <p className="text-sm">{adminFlash(lang, query.ok)}</p> : null}
      {query.error ? <p className="text-sm text-bad">{adminFlash(lang, query.error)}</p> : null}
      <p className="text-sm text-steel"><Tx k="admin_riders_help" /></p>
      {partners.map((rider) => {
        const hint = dev ? devPinHint(String(rider.pin_hash || "")) : null;
        return (
          <div key={String(rider.id)} className="space-y-2 rounded-2xl border border-line bg-white p-3">
            <form action={saveDeliveryRider} className="grid gap-2 md:grid-cols-3">
              <input type="hidden" name="id" value={String(rider.id)} />
              <input name="name" defaultValue={String(rider.name)} className={field} />
              <input name="phone" defaultValue={String(rider.phone)} className={field} />
              <input name="pin" placeholder={t(lang, "admin_new_pin")} className={field} />
              <select name="cityId" defaultValue={String(rider.city_id || "")} className={field}>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
              <select name="warehouseId" defaultValue={String(rider.warehouse_id || "")} className={field}><option value="">{t(lang, "admin_no_warehouse")}</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select>
              <select name="vehicleType" defaultValue={String(rider.vehicle_type)} className={field}>{VEHICLES.map((vehicle) => <option key={vehicle} value={vehicle}>{adminVehicle(lang, vehicle)}</option>)}</select>
              <input name="maxLoadKg" defaultValue={String(rider.max_load_kg)} className={field} />
              <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="online" defaultChecked={Boolean(rider.online)} /> <Tx k="admin_online" /></label>
              <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="active" defaultChecked={Boolean(rider.active)} /> <Tx k="admin_active" /></label>
              <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="test" defaultChecked={Boolean(rider.is_test)} /> <Tx k="admin_test_rider" /></label>
              <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save" /></button>
            </form>
            <p className="text-sm">
              {rider.demo ? "DEMO · " : ""}
              {rider.is_test ? <TestTag on /> : null}{" "}
              {t(lang, "admin_delivered_n", { n: completedDeliveries(Number(rider.id)) })} · {t(lang, "admin_last_ping", { when: rider.last_ping_at ? formatWhen(String(rider.last_ping_at), lang) : t(lang, "admin_none") })}
              {hint ? ` · ${t(lang, "admin_dev_pin", { pin: hint })}` : ""}
            </p>
            <form action={deleteDeliveryRider}><input type="hidden" name="id" value={String(rider.id)} /><button className="h-11 rounded-lg border border-line px-3 text-sm font-medium"><Tx k="admin_remove" /></button></form>
          </div>
        );
      })}
      <form action={saveDeliveryRider} className="grid gap-2 md:grid-cols-3">
        <input name="name" required placeholder={t(lang, "name")} className={field} />
        <input name="phone" required placeholder={t(lang, "rider_mobile")} className={field} />
        <input name="pin" required placeholder={t(lang, "admin_pin_4")} className={field} />
        <select name="cityId" className={field}>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
        <select name="warehouseId" className={field}><option value="">{t(lang, "admin_no_warehouse")}</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select>
        <select name="vehicleType" className={field}>{VEHICLES.map((vehicle) => <option key={vehicle} value={vehicle}>{adminVehicle(lang, vehicle)}</option>)}</select>
        <input name="maxLoadKg" placeholder={t(lang, "admin_max_kg")} defaultValue="30" className={field} />
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="active" defaultChecked /> <Tx k="admin_active" /></label>
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="test" /> <Tx k="admin_test_rider" /></label>
        <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_add_partner" /></button>
      </form>
      <h2 className="pt-4 text-xl font-semibold"><Tx k="admin_staff_riders" /></h2>
      {staffRiders.map((rider) => {
        const delivered = sqlite.prepare("SELECT COUNT(*) as n FROM orders WHERE rider_id = ? AND status = 'delivered' AND COALESCE(is_test, 0) = 0").get(rider.id) as { n: number };
        const paid = sqlite.prepare("SELECT COALESCE(SUM(amount_paise),0) as n FROM rider_payouts WHERE rider_id = ?").get(rider.id) as { n: number };
        const due = delivered.n * Number(rider.commission_paise) - paid.n;
        return (
          <div key={String(rider.id)} className="space-y-2 rounded-2xl border border-line bg-white p-3">
            <form action={saveRider} className="grid gap-2 md:grid-cols-3">
              <input type="hidden" name="id" value={String(rider.id)} />
              <input name="name" defaultValue={String(rider.name)} className={field} />
              <input name="phone" defaultValue={String(rider.phone)} className={field} />
              <input name="commission" defaultValue={Number(rider.commission_paise) / 100} className={field} />
              <select name="storeId" defaultValue={String(rider.store_id || "")} className={field}><option value="">{t(lang, "admin_any_store")}</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
              <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="active" defaultChecked={Boolean(rider.active)} /> <Tx k="admin_active" /></label>
              <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save" /></button>
            </form>
            <p className="text-sm">{t(lang, "admin_delivered_n", { n: delivered.n })} · {t(lang, "admin_due", { amount: formatInr(due) })}</p>
            <form action={payRider} className="flex gap-2">
              <input type="hidden" name="riderId" value={String(rider.id)} />
              <input name="amount" placeholder={t(lang, "admin_payout_rs")} className={field} />
              <input name="note" placeholder={t(lang, "admin_utr_note")} className={`flex-1 ${field}`} />
              <button className="h-11 rounded-lg bg-coral-dk px-3 font-medium text-white"><Tx k="admin_pay" /></button>
            </form>
          </div>
        );
      })}
      <form action={saveRider} className="grid gap-2 md:grid-cols-2">
        <input name="name" required placeholder={t(lang, "name")} className={field} />
        <input name="email" type="email" required placeholder={t(lang, "admin_email_login")} className={field} />
        <input name="phone" placeholder={t(lang, "phone")} className={field} />
        <input name="password" type="password" required placeholder={t(lang, "admin_password_8")} className={field} />
        <input name="commission" placeholder={t(lang, "admin_per_delivered")} className={field} />
        <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_add_staff_rider" /></button>
      </form>
    </div>
  );
}
