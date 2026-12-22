import Link from "next/link";
import { Tx } from "@/components/language";
import { adminDeliveryStatus, adminFlash, adminOrderStatus, adminVehicle } from "@/components/admin-ui";
import { orderAutoAssign, createTask, removeIncentive, saveDispatchRule, saveIncentiveRule, taskAction } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { fleetRows, openDispatchWork, ruleFor } from "@/lib/phase23-data";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr, formatWhen } from "@/lib/money";
import { formatKg } from "@/lib/fleet";

const field = "h-11 rounded-lg border border-line px-2";

export default async function AutoDispatchPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; city?: string }> }) {
  await requireStaff("orders.assign");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const cityId = Number(query.city || cities[0]?.id || 0) || 0;
  const stores = getSqlite().prepare("SELECT id, name, city_id as cityId FROM stores WHERE city_id = ? ORDER BY name").all(cityId) as { id: number; name: string; cityId: number }[];
  const warehouses = getSqlite().prepare("SELECT id, name, city_id as cityId FROM warehouses WHERE city_id = ? ORDER BY name").all(cityId) as { id: number; name: string; cityId: number }[];
  const riders = getSqlite().prepare("SELECT id, name FROM riders WHERE city_id = ? AND active = 1 ORDER BY name").all(cityId) as { id: number; name: string }[];
  const rule = ruleFor(cityId, 0);
  const fleet = fleetRows(cityId);
  const work = openDispatchWork(cityId);
  const incentives = getSqlite().prepare("SELECT * FROM rider_incentive_rules WHERE city_id = ? ORDER BY id").all(cityId) as Record<string, string | number>[];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-4xl font-semibold"><Tx k="admin_auto_dispatch" /></h1>
        <Link className="text-sm font-medium underline" href="/admin/dispatch"><Tx k="admin_manual_dispatch" /></Link>
      </div>
      {query.ok ? <p className="text-sm">{adminFlash(lang, query.ok)}</p> : null}
      {query.error ? <p className="text-sm text-bad">{adminFlash(lang, query.error)}</p> : null}
      <form className="flex gap-2">
        <select name="city" defaultValue={String(cityId)} className={field}>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
        <button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_show_city" /></button>
      </form>
      <form action={saveDispatchRule} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-3">
        <h2 className="font-semibold md:col-span-3"><Tx k="admin_rules_city" /></h2>
        <p className="text-sm text-steel md:col-span-3"><Tx k="admin_rules_help" /></p>
        <input type="hidden" name="cityId" value={cityId} />
        <input type="hidden" name="storeId" value="0" />
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked={Boolean(rule?.enabled)} /> <Tx k="admin_auto_on" /></label>
        <select name="trigger" defaultValue={rule?.triggerStatus || "confirmed"} className={field}><option value="placed">{t(lang, "status_placed")}</option><option value="confirmed">{t(lang, "status_confirmed")}</option><option value="packed">{t(lang, "admin_packed")}</option></select>
        <input name="radius" defaultValue={rule?.maxRadiusKm ?? 15} placeholder={t(lang, "admin_max_radius")} className={field} />
        <input name="maxActive" defaultValue={rule?.maxActiveOrders ?? 3} placeholder={t(lang, "admin_max_active")} className={field} />
        <select name="mode" defaultValue={rule?.assignmentMode || "direct_assign"} className={field}><option value="direct_assign">{t(lang, "admin_direct_assign")}</option><option value="send_request">{t(lang, "admin_send_request")}</option></select>
        <input name="timeout" defaultValue={rule?.requestTimeoutSec ?? 45} placeholder={t(lang, "admin_accept_timeout")} className={field} />
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="matchVehicle" defaultChecked={rule ? Boolean(rule.matchVehicle) : true} /> <Tx k="admin_match_vehicle" /></label>
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="proofPickup" defaultChecked={Boolean(rule?.proofPickup)} /> <Tx k="admin_proof_pickup" /></label>
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="proofDelivery" defaultChecked={Boolean(rule?.proofDelivery)} /> <Tx k="admin_proof_delivery" /></label>
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="restrictPickup" defaultChecked={Boolean(rule?.restrictPickup)} /> <Tx k="admin_restrict_pickup" /></label>
        <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_save_rules" /></button>
      </form>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold"><Tx k="admin_live_fleet" /></h2>
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead><tr className="border-b border-line"><th className="p-2 font-medium"><Tx k="admin_rider" /></th><th className="font-medium"><Tx k="admin_state" /></th><th className="font-medium"><Tx k="admin_vehicle" /></th><th className="font-medium"><Tx k="admin_load" /></th><th className="font-medium"><Tx k="admin_active" /></th><th className="font-medium"><Tx k="admin_gps" /></th><th className="font-medium"><Tx k="admin_km_wh" /></th></tr></thead>
            <tbody>
              {fleet.map((rider) => (
                <tr key={rider.id} className="border-b border-line">
                  <td className="p-2">{rider.name}{rider.isTest ? " · TEST" : ""}</td>
                  <td>{rider.state}</td>
                  <td>{adminVehicle(lang, String(rider.vehicleType))}</td>
                  <td>{rider.maxLoadKg} kg</td>
                  <td>{rider.activeTasks}</td>
                  <td>{rider.lat != null ? `${rider.lat.toFixed(4)}, ${rider.lon?.toFixed(4)}` : "—"} {rider.gpsAt ? `· ${formatWhen(rider.gpsAt, lang)}` : ""}</td>
                  <td>{rider.distanceKm == null ? "—" : rider.distanceKm}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold"><Tx k="admin_orders" /></h2>
        {work.orders.map((order) => (
          <article key={order.id} className="space-y-2 rounded-2xl border border-line bg-white p-3 text-sm">
            <p className="font-semibold"><Link className="underline" href={`/admin/orders/${order.id}`}>{order.number}</Link> · {order.city} · {adminOrderStatus(lang, order.status)} · {order.deliveryStatus ? adminDeliveryStatus(lang, order.deliveryStatus) : t(lang, "admin_unassigned")} · {formatInr(order.total)} · {formatKg(order.grams || 0)}</p>
            <div className="flex flex-wrap gap-2">
              <form action={orderAutoAssign}><input type="hidden" name="orderId" value={order.id} /><input type="hidden" name="next" value={`/admin/auto-dispatch?city=${cityId}`} /><button className="h-11 rounded-lg bg-coral-dk px-3 font-medium text-white"><Tx k="admin_auto_assign" /></button></form>
              <form action={orderAutoAssign} className="flex flex-wrap gap-2">
                <input type="hidden" name="orderId" value={order.id} />
                <input type="hidden" name="mode" value="manual" />
                <input type="hidden" name="next" value={`/admin/auto-dispatch?city=${cityId}`} />
                <select name="riderId" className={field}>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select>
                <button className="h-11 rounded-lg bg-navy px-3 font-medium text-white"><Tx k="admin_manual_assign" /></button>
              </form>
              <form action={orderAutoAssign} className="flex flex-wrap gap-2">
                <input type="hidden" name="orderId" value={order.id} />
                <input type="hidden" name="mode" value="request" />
                <input type="hidden" name="next" value={`/admin/auto-dispatch?city=${cityId}`} />
                <select name="riderId" className={field}>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select>
                <button className="h-11 rounded-lg border border-line px-3 font-medium"><Tx k="admin_send_request" /></button>
              </form>
            </div>
          </article>
        ))}
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold"><Tx k="admin_manual_tasks" /></h2>
        {work.tasks.map((task) => (
          <article key={String(task.id)} className="space-y-2 rounded-2xl border border-line bg-white p-3 text-sm">
            <p className="font-semibold">{t(lang, "admin_task_line", { id: String(task.id), status: String(task.status), city: String(task.city) })}</p>
            <p>{t(lang, "admin_pickup_line", { address: String(task.pickup_address), contact: String(task.pickup_contact), phone: String(task.pickup_phone) })}</p>
            <p>{t(lang, "admin_drop_line", { address: String(task.drop_address), contact: String(task.drop_contact), phone: String(task.drop_phone) })}</p>
            <p>{t(lang, "admin_task_meta", { qty: String(task.qty), items: String(task.items), value: formatInr(Number(task.value_paise || 0)), kg: String(task.load_kg), rider: String(task.rider_id || t(lang, "admin_none")) })}</p>
            <div className="flex flex-wrap gap-2">
              <form action={taskAction}><input type="hidden" name="id" value={String(task.id)} /><input type="hidden" name="kind" value="auto" /><button className="h-11 rounded-lg bg-coral-dk px-3 font-medium text-white"><Tx k="admin_auto_assign" /></button></form>
              <form action={taskAction} className="flex flex-wrap gap-2">
                <input type="hidden" name="id" value={String(task.id)} />
                <input type="hidden" name="kind" value="manual" />
                <select name="riderId" className={field}>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select>
                <button className="h-11 rounded-lg bg-navy px-3 font-medium text-white"><Tx k="admin_manual_assign" /></button>
              </form>
              <form action={taskAction} className="flex flex-wrap gap-2">
                <input type="hidden" name="id" value={String(task.id)} />
                <input type="hidden" name="kind" value="request" />
                <select name="riderId" className={field}>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select>
                <button className="h-11 rounded-lg border border-line px-3 font-medium"><Tx k="admin_send_request" /></button>
              </form>
              <form action={taskAction} className="flex flex-wrap gap-2">
                <input type="hidden" name="id" value={String(task.id)} />
                <input name="pickupProof" placeholder={t(lang, "admin_pickup_proof")} className={field} />
                <input type="hidden" name="kind" value="picked_up" />
                <button className="h-11 rounded-lg border border-line px-3 font-medium"><Tx k="admin_picked_up" /></button>
              </form>
              <form action={taskAction} className="flex flex-wrap gap-2">
                <input type="hidden" name="id" value={String(task.id)} />
                <input name="deliveryProof" placeholder={t(lang, "admin_delivery_proof")} className={field} />
                <input type="hidden" name="kind" value="delivered" />
                <button className="h-11 rounded-lg border border-line px-3 font-medium"><Tx k="status_delivered" /></button>
              </form>
              <form action={taskAction}><input type="hidden" name="id" value={String(task.id)} /><input type="hidden" name="kind" value="cancelled" /><button className="h-11 rounded-lg border border-line px-3 font-medium"><Tx k="admin_cancel" /></button></form>
            </div>
          </article>
        ))}
        <form action={createTask} className="grid gap-2 md:grid-cols-3">
          <input type="hidden" name="cityId" value={cityId} />
          <input name="pickupAddress" required placeholder={t(lang, "admin_pickup_address")} className={field} />
          <input name="pickupContact" placeholder={t(lang, "admin_pickup_contact")} className={field} />
          <input name="pickupPhone" placeholder={t(lang, "admin_pickup_phone")} className={field} />
          <input name="dropAddress" required placeholder={t(lang, "admin_drop_address")} className={field} />
          <input name="dropContact" placeholder={t(lang, "admin_drop_contact")} className={field} />
          <input name="dropPhone" placeholder={t(lang, "admin_drop_phone")} className={field} />
          <input name="items" placeholder={t(lang, "admin_items")} className={field} />
          <input name="qty" placeholder={t(lang, "qty")} defaultValue="1" className={field} />
          <input name="value" placeholder={t(lang, "admin_value_rs")} className={field} />
          <input name="loadKg" placeholder={t(lang, "admin_load_kg")} className={field} />
          <input name="instructions" placeholder={t(lang, "admin_instructions")} className={field} />
          <select name="storeId" className={field}><option value="">{t(lang, "admin_store")}</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
          <select name="warehouseId" className={field}><option value="">{t(lang, "admin_nav_warehouses")}</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select>
          <select name="assign" className={field}><option value="">{t(lang, "admin_leave_unassigned")}</option><option value="auto">{t(lang, "admin_auto_now")}</option><option value="manual">{t(lang, "admin_assign_selected")}</option></select>
          <select name="riderId" className={field}><option value="">{t(lang, "admin_rider")}</option>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select>
          <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_create_task" /></button>
        </form>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold"><Tx k="admin_incentives" /></h2>
        {incentives.map((ruleRow) => (
          <form key={String(ruleRow.id)} action={saveIncentiveRule} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-4">
            <input type="hidden" name="id" value={String(ruleRow.id)} />
            <input type="hidden" name="cityId" value={cityId} />
            <select name="kind" defaultValue={String(ruleRow.kind)} className={field}><option value="distance">{t(lang, "admin_dist_km")}</option><option value="time">{t(lang, "admin_peak_time")}</option><option value="tier">{t(lang, "admin_daily_tier")}</option></select>
            <input name="label" defaultValue={String(ruleRow.label || "")} placeholder={t(lang, "admin_label")} className={field} />
            <input name="threshold" defaultValue={String(ruleRow.threshold)} placeholder={t(lang, "admin_km_or_del")} className={field} />
            <input name="amount" defaultValue={Number(ruleRow.amount_paise) / 100} placeholder="₹" className={field} />
            <input name="peakStart" defaultValue={String(ruleRow.peak_start || "")} placeholder={t(lang, "admin_peak_start")} className={field} />
            <input name="peakEnd" defaultValue={String(ruleRow.peak_end || "")} placeholder={t(lang, "admin_peak_end")} className={field} />
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="perUnit" defaultChecked={Boolean(ruleRow.per_unit)} /> <Tx k="admin_per_km_chk" /></label>
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked={Boolean(ruleRow.enabled)} /> <Tx k="admin_on" /></label>
            <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save" /></button>
          </form>
        ))}
        {incentives.map((ruleRow) => <form key={`del-${ruleRow.id}`} action={removeIncentive}><input type="hidden" name="id" value={String(ruleRow.id)} /><input type="hidden" name="cityId" value={cityId} /><button className="text-sm font-medium underline">{t(lang, "admin_remove_rule", { name: String(ruleRow.label || ruleRow.kind) })}</button></form>)}
        <form action={saveIncentiveRule} className="grid gap-2 md:grid-cols-4">
          <input type="hidden" name="cityId" value={cityId} />
          <select name="kind" className={field}><option value="distance">{t(lang, "admin_dist_above")}</option><option value="time">{t(lang, "admin_peak_bonus")}</option><option value="tier">{t(lang, "admin_del_per_day")}</option></select>
          <input name="label" placeholder={t(lang, "admin_label")} className={field} />
          <input name="threshold" placeholder={t(lang, "admin_threshold")} className={field} />
          <input name="amount" placeholder={t(lang, "admin_amount_rs")} className={field} />
          <input name="peakStart" placeholder="18:00" className={field} />
          <input name="peakEnd" placeholder="21:00" className={field} />
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="perUnit" /> <Tx k="admin_per_km_chk" /></label>
          <input type="hidden" name="enabled" value="on" />
          <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_add_incentive" /></button>
        </form>
      </section>
    </div>
  );
}
