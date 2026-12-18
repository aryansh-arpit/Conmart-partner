import Link from "next/link";
import { orderAutoAssign, createTask, removeIncentive, saveDispatchRule, saveIncentiveRule, taskAction } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { fleetRows, openDispatchWork, ruleFor } from "@/lib/phase23-data";
import { formatInr, formatWhen } from "@/lib/money";
import { formatKg } from "@/lib/fleet";

const field = "h-11 rounded-lg border border-line px-2";

export default async function AutoDispatchPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; city?: string }> }) {
  await requireStaff("orders.assign");
  const query = await searchParams;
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
        <h1 className="display text-4xl">Auto-dispatch</h1>
        <Link className="text-sm font-semibold underline" href="/admin/dispatch">Manual dispatch</Link>
      </div>
      {query.ok ? <p className="text-sm">{query.ok}</p> : null}
      {query.error ? <p className="text-sm text-bad">{query.error}</p> : null}
      <form className="flex gap-2">
        <select name="city" defaultValue={String(cityId)} className={field}>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
        <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Show city</button>
      </form>
      <form action={saveDispatchRule} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-3">
        <h2 className="font-semibold md:col-span-3">Rules for this city</h2>
        <p className="text-sm text-steel md:col-span-3">Auto-assign stays off until you turn it on. Store-wide rules use store 0 (all stores).</p>
        <input type="hidden" name="cityId" value={cityId} />
        <input type="hidden" name="storeId" value="0" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={Boolean(rule?.enabled)} /> Auto-assign on</label>
        <select name="trigger" defaultValue={rule?.triggerStatus || "confirmed"} className={field}><option value="placed">Placed</option><option value="confirmed">Confirmed</option><option value="packed">Packed</option></select>
        <input name="radius" defaultValue={rule?.maxRadiusKm ?? 15} placeholder="Max radius km" className={field} />
        <input name="maxActive" defaultValue={rule?.maxActiveOrders ?? 3} placeholder="Max active orders" className={field} />
        <select name="mode" defaultValue={rule?.assignmentMode || "direct_assign"} className={field}><option value="direct_assign">Direct assign</option><option value="send_request">Send request</option></select>
        <input name="timeout" defaultValue={rule?.requestTimeoutSec ?? 45} placeholder="Accept timeout sec" className={field} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="matchVehicle" defaultChecked={rule ? Boolean(rule.matchVehicle) : true} /> Match vehicle and load</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="proofPickup" defaultChecked={Boolean(rule?.proofPickup)} /> Proof of pickup required</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="proofDelivery" defaultChecked={Boolean(rule?.proofDelivery)} /> Proof of delivery required</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="restrictPickup" defaultChecked={Boolean(rule?.restrictPickup)} /> Restrict pickup before ready</label>
        <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Save rules</button>
      </form>
      <section className="space-y-2">
        <h2 className="text-xl font-extrabold">Live fleet</h2>
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead><tr className="border-b border-line"><th className="p-2">Rider</th><th>State</th><th>Vehicle</th><th>Load</th><th>Active</th><th>GPS</th><th>Km from warehouse</th></tr></thead>
            <tbody>
              {fleet.map((rider) => (
                <tr key={rider.id} className="border-b border-line">
                  <td className="p-2">{rider.name}{rider.isTest ? " · TEST" : ""}</td>
                  <td className="capitalize">{rider.state}</td>
                  <td>{String(rider.vehicleType).replaceAll("_", " ")}</td>
                  <td>{rider.maxLoadKg} kg</td>
                  <td>{rider.activeTasks}</td>
                  <td>{rider.lat != null ? `${rider.lat.toFixed(4)}, ${rider.lon?.toFixed(4)}` : "—"} {rider.gpsAt ? `· ${formatWhen(rider.gpsAt)}` : ""}</td>
                  <td>{rider.distanceKm == null ? "—" : rider.distanceKm}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-extrabold">Orders</h2>
        {work.orders.map((order) => (
          <article key={order.id} className="space-y-2 rounded-2xl border border-line bg-white p-3 text-sm">
            <p className="font-semibold"><Link className="underline" href={`/admin/orders/${order.id}`}>{order.number}</Link> · {order.city} · {order.status} · {order.deliveryStatus || "unassigned"} · {formatInr(order.total)} · {formatKg(order.grams || 0)}</p>
            <div className="flex flex-wrap gap-2">
              <form action={orderAutoAssign}><input type="hidden" name="orderId" value={order.id} /><input type="hidden" name="next" value={`/admin/auto-dispatch?city=${cityId}`} /><button className="h-11 rounded-lg bg-amber px-3 font-semibold text-navy">Auto-assign</button></form>
              <form action={orderAutoAssign} className="flex flex-wrap gap-2">
                <input type="hidden" name="orderId" value={order.id} />
                <input type="hidden" name="mode" value="manual" />
                <input type="hidden" name="next" value={`/admin/auto-dispatch?city=${cityId}`} />
                <select name="riderId" className={field}>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select>
                <button className="h-11 rounded-lg bg-navy px-3 text-white">Manual assign</button>
              </form>
              <form action={orderAutoAssign} className="flex flex-wrap gap-2">
                <input type="hidden" name="orderId" value={order.id} />
                <input type="hidden" name="mode" value="request" />
                <input type="hidden" name="next" value={`/admin/auto-dispatch?city=${cityId}`} />
                <select name="riderId" className={field}>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select>
                <button className="h-11 rounded-lg border border-line px-3">Send request</button>
              </form>
            </div>
          </article>
        ))}
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-extrabold">Manual delivery tasks</h2>
        {work.tasks.map((task) => (
          <article key={String(task.id)} className="space-y-2 rounded-2xl border border-line bg-white p-3 text-sm">
            <p className="font-semibold">Task {task.id} · {task.status} · {task.city}</p>
            <p>Pickup: {task.pickup_address} · {task.pickup_contact} {task.pickup_phone}</p>
            <p>Drop: {task.drop_address} · {task.drop_contact} {task.drop_phone}</p>
            <p>{task.qty} × {task.items} · {formatInr(Number(task.value_paise || 0))} · {task.load_kg} kg · rider {task.rider_id || "none"}</p>
            <div className="flex flex-wrap gap-2">
              <form action={taskAction}><input type="hidden" name="id" value={String(task.id)} /><input type="hidden" name="kind" value="auto" /><button className="h-11 rounded-lg bg-amber px-3 font-semibold text-navy">Auto-assign</button></form>
              <form action={taskAction} className="flex flex-wrap gap-2">
                <input type="hidden" name="id" value={String(task.id)} />
                <input type="hidden" name="kind" value="manual" />
                <select name="riderId" className={field}>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select>
                <button className="h-11 rounded-lg bg-navy px-3 text-white">Manual assign</button>
              </form>
              <form action={taskAction} className="flex flex-wrap gap-2">
                <input type="hidden" name="id" value={String(task.id)} />
                <input type="hidden" name="kind" value="request" />
                <select name="riderId" className={field}>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select>
                <button className="h-11 rounded-lg border border-line px-3">Send request</button>
              </form>
              <form action={taskAction} className="flex flex-wrap gap-2">
                <input type="hidden" name="id" value={String(task.id)} />
                <input name="pickupProof" placeholder="Pickup proof" className={field} />
                <input type="hidden" name="kind" value="picked_up" />
                <button className="h-11 rounded-lg border border-line px-3">Picked up</button>
              </form>
              <form action={taskAction} className="flex flex-wrap gap-2">
                <input type="hidden" name="id" value={String(task.id)} />
                <input name="deliveryProof" placeholder="Delivery proof" className={field} />
                <input type="hidden" name="kind" value="delivered" />
                <button className="h-11 rounded-lg border border-line px-3">Delivered</button>
              </form>
              <form action={taskAction}><input type="hidden" name="id" value={String(task.id)} /><input type="hidden" name="kind" value="cancelled" /><button className="h-11 rounded-lg border border-line px-3">Cancel</button></form>
            </div>
          </article>
        ))}
        <form action={createTask} className="grid gap-2 md:grid-cols-3">
          <input type="hidden" name="cityId" value={cityId} />
          <input name="pickupAddress" required placeholder="Pickup address" className={field} />
          <input name="pickupContact" placeholder="Pickup contact" className={field} />
          <input name="pickupPhone" placeholder="Pickup phone" className={field} />
          <input name="dropAddress" required placeholder="Drop-off address" className={field} />
          <input name="dropContact" placeholder="Drop contact" className={field} />
          <input name="dropPhone" placeholder="Drop phone" className={field} />
          <input name="items" placeholder="Items" className={field} />
          <input name="qty" placeholder="Qty" defaultValue="1" className={field} />
          <input name="value" placeholder="Value ₹" className={field} />
          <input name="loadKg" placeholder="Load kg" className={field} />
          <input name="instructions" placeholder="Instructions" className={field} />
          <select name="storeId" className={field}><option value="">Store</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
          <select name="warehouseId" className={field}><option value="">Warehouse</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}</select>
          <select name="assign" className={field}><option value="">Leave unassigned</option><option value="auto">Auto-assign now</option><option value="manual">Assign selected rider</option></select>
          <select name="riderId" className={field}><option value="">Rider</option>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.name}</option>)}</select>
          <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Create task</button>
        </form>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-extrabold">Rider incentives</h2>
        {incentives.map((ruleRow) => (
          <form key={String(ruleRow.id)} action={saveIncentiveRule} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-4">
            <input type="hidden" name="id" value={String(ruleRow.id)} />
            <input type="hidden" name="cityId" value={cityId} />
            <select name="kind" defaultValue={String(ruleRow.kind)} className={field}><option value="distance">Distance ₹/km</option><option value="time">Peak time</option><option value="tier">Daily tier</option></select>
            <input name="label" defaultValue={String(ruleRow.label || "")} placeholder="Label" className={field} />
            <input name="threshold" defaultValue={String(ruleRow.threshold)} placeholder="Km or deliveries" className={field} />
            <input name="amount" defaultValue={Number(ruleRow.amount_paise) / 100} placeholder="₹" className={field} />
            <input name="peakStart" defaultValue={String(ruleRow.peak_start || "")} placeholder="Peak start" className={field} />
            <input name="peakEnd" defaultValue={String(ruleRow.peak_end || "")} placeholder="Peak end" className={field} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="perUnit" defaultChecked={Boolean(ruleRow.per_unit)} /> Per km</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={Boolean(ruleRow.enabled)} /> On</label>
            <button className="h-11 rounded-lg bg-navy text-sm text-white">Save</button>
          </form>
        ))}
        {incentives.map((ruleRow) => <form key={`del-${ruleRow.id}`} action={removeIncentive}><input type="hidden" name="id" value={String(ruleRow.id)} /><input type="hidden" name="cityId" value={cityId} /><button className="text-sm underline">Remove {ruleRow.label || ruleRow.kind}</button></form>)}
        <form action={saveIncentiveRule} className="grid gap-2 md:grid-cols-4">
          <input type="hidden" name="cityId" value={cityId} />
          <select name="kind" className={field}><option value="distance">Distance ₹/km above threshold</option><option value="time">Peak / on-window bonus</option><option value="tier">Deliveries per day</option></select>
          <input name="label" placeholder="Label" className={field} />
          <input name="threshold" placeholder="Threshold" className={field} />
          <input name="amount" placeholder="Amount ₹" className={field} />
          <input name="peakStart" placeholder="18:00" className={field} />
          <input name="peakEnd" placeholder="21:00" className={field} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="perUnit" /> Per km</label>
          <input type="hidden" name="enabled" value="on" />
          <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Add incentive</button>
        </form>
      </section>
    </div>
  );
}
