import { Tx } from "@/components/language";
import { TestTag } from "@/components/test-tag";
import { adminDeliveryStatus, adminEventNote, adminFlash, adminOrderStatus, adminVehicle } from "@/components/admin-ui";
import { dispatchAssign, pushSyncPing } from "@/lib/actions/phase2";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { deliveryTimeline } from "@/lib/delivery";
import { formatKg } from "@/lib/fleet";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr, formatWhen } from "@/lib/money";
import { recentSync } from "@/lib/partner-sync";

export const dynamic = "force-dynamic";

export default async function DispatchPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("orders.assign");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const sqlite = getSqlite();
  const orders = sqlite.prepare(
    `SELECT o.id, o.number, o.status, o.is_test as isTest, o.delivery_status as deliveryStatus, o.guest_name as name, o.address_line as address,
            o.pincode, o.load_grams as loadGrams, o.vehicle_class as vehicleClass, o.failure_reason as failureReason,
            o.pod_photo_url as podPhoto, o.pod_recipient as podRecipient, o.pod_otp as podOtp, o.pod_verified_at as podAt,
            o.total_paise as total, o.city_id as cityId, c.name as cityName, w.name as warehouseName
     FROM orders o JOIN cities c ON c.id = o.city_id
     LEFT JOIN warehouses w ON w.id = o.warehouse_id
     WHERE o.status NOT IN ('cancelled')
     ORDER BY o.id DESC LIMIT 40`,
  ).all() as Record<string, string | number | null>[];
  const riders = sqlite.prepare(
    `SELECT r.id, r.name, r.vehicle_type as vehicleType, r.max_load_kg as maxLoadKg, r.online, r.is_test as isTest, r.city_id as cityId, c.name as city
     FROM riders r LEFT JOIN cities c ON c.id = r.city_id WHERE r.active = 1 ORDER BY c.name, r.name`,
  ).all() as { id: number; name: string; vehicleType: string; maxLoadKg: number; online: number; isTest: number; cityId: number; city: string }[];
  const sync = recentSync(8);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-4xl font-semibold"><Tx k="admin_nav_dispatch" /></h1>
        <a className="text-sm font-medium underline" href="/admin/auto-dispatch"><Tx k="admin_auto_dispatch" /></a>
      </div>
      {query.ok ? <p className="text-sm">{adminFlash(lang, query.ok)}</p> : null}
      {query.error ? <p className="text-sm text-bad">{adminFlash(lang, query.error)}</p> : null}
      <form action={pushSyncPing}><button className="h-11 rounded-lg border border-line px-3 text-sm font-medium"><Tx k="admin_ping_sync" /></button></form>
      <section className="rounded-2xl border border-line bg-white p-3 text-sm">
        <h2 className="font-semibold"><Tx k="admin_partner_sync" /></h2>
        {!sync.length ? <p className="text-steel"><Tx k="admin_no_sync" /></p> : null}
        {sync.map((row) => <p key={row.id}>{formatWhen(row.createdAt, lang)} · {row.direction} {row.kind} · {row.ok ? t(lang, "admin_ok_word") : t(lang, "admin_failed")} · {row.detail} · {row.bytes} bytes</p>)}
      </section>
      {orders.map((order) => {
        const items = sqlite.prepare("SELECT name, qty FROM order_items WHERE order_id = ?").all(order.id) as { name: string; qty: number }[];
        const events = deliveryTimeline(Number(order.id));
        const cityRiders = riders.filter((rider) => rider.cityId === Number(order.cityId));
        const vehicle = String(order.vehicleClass || "");
        return (
          <article key={String(order.id)} className="space-y-2 rounded-2xl border border-line bg-white p-3">
            <p className="font-semibold">{order.number}<TestTag on={Number(order.isTest)} /> · {order.cityName} · {formatInr(Number(order.total))}</p>
            <p className="text-sm">{order.name} · {order.address} {order.pincode}</p>
            <p className="text-sm">{formatKg(Number(order.loadGrams || 0))} · {vehicle ? adminVehicle(lang, vehicle) : t(lang, "admin_unplanned")} · {order.warehouseName || t(lang, "admin_no_wh")} · {order.deliveryStatus ? adminDeliveryStatus(lang, String(order.deliveryStatus)) : adminOrderStatus(lang, String(order.status))}</p>
            <ul className="text-sm">{items.map((item) => <li key={item.name}>{item.qty} × {item.name}</li>)}</ul>
            <div className="flex flex-wrap gap-2">
              <form action={dispatchAssign} className="flex flex-wrap gap-2">
                <input type="hidden" name="orderId" value={String(order.id)} />
                <input type="hidden" name="mode" value="manual" />
                <select name="riderId" className="h-11 rounded-lg border border-line px-2">
                  {cityRiders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}{rider.isTest ? " · TEST" : ""} · {adminVehicle(lang, rider.vehicleType)} · {rider.maxLoadKg} kg{rider.online ? ` · ${t(lang, "admin_online")}` : ""}</option>)}
                </select>
                <button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_assign" /></button>
              </form>
              <form action={dispatchAssign}>
                <input type="hidden" name="orderId" value={String(order.id)} />
                <input type="hidden" name="mode" value="auto" />
                <button className="h-11 rounded-lg bg-coral-dk px-3 text-sm font-medium text-white"><Tx k="admin_smart_assign" /></button>
              </form>
            </div>
            {events.length ? <ol className="text-xs text-steel">{events.map((event) => <li key={`${event.status}${event.at}`}>{formatWhen(event.at, lang)} · {adminDeliveryStatus(lang, event.status) || event.status} · {adminEventNote(lang, event.note)}</li>)}</ol> : null}
            {order.podOtp ? <p className="text-sm">{t(lang, "admin_otp_not_sent", { otp: String(order.podOtp) })}</p> : null}
            {order.podRecipient ? <p className="text-sm">{t(lang, "admin_pod", { name: String(order.podRecipient) })}</p> : null}
            {order.podPhoto ? <img src={String(order.podPhoto)} alt={t(lang, "admin_pod_alt")} className="max-h-40 rounded-xl" /> : null}
            {order.failureReason ? <p className="text-sm text-bad">{order.failureReason}</p> : null}
          </article>
        );
      })}
    </div>
  );
}
