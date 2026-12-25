import { createDeliveryTrip, finalizeDeliveryTrip } from "@/lib/actions/delivery-fee-admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { cityFeeSettings, deliveryFeeEngineOn, engineEnableBlockReason, listTrips, previewTrip } from "@/lib/delivery-fee";
import { FARE_VEHICLE_LABELS } from "@/lib/delivery-fee";
import { formatInr } from "@/lib/money";
import { isVehicle } from "@/lib/fleet";

export const dynamic = "force-dynamic";

export default async function DeliveryTripsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; cityId?: string; orders?: string }>;
}) {
  await requireStaff("orders.assign");
  const query = await searchParams;
  const sqlite = getSqlite();
  const cities = sqlite.prepare("SELECT id, name FROM cities WHERE enabled = 1 ORDER BY name").all() as { id: number; name: string }[];
  const cityId = Number(query.cityId) || cities[0]?.id || 0;
  const engineOn = cityId ? deliveryFeeEngineOn(cityId) : false;
  const settings = cityId ? cityFeeSettings(cityId) : null;
  const openOrders = cityId
    ? (sqlite
        .prepare(
          `SELECT id, number, pincode, load_grams as loadGrams, vehicle_class as vehicleClass,
                  COALESCE(delivery_load_estimated, 0) as estimated, delivery_paise as deliveryPaise, status
           FROM orders
           WHERE city_id = ? AND status NOT IN ('cancelled', 'delivered')
           ORDER BY id DESC LIMIT 40`,
        )
        .all(cityId) as { id: number; number: string; pincode: string; loadGrams: number; vehicleClass: string; estimated: number; deliveryPaise: number; status: string }[])
    : [];
  const selected = String(query.orders || "")
    .split(",")
    .map((value) => Number(value))
    .filter((id) => id > 0);
  const preview = engineOn && selected.length ? previewTrip({ cityId, orderIds: selected }) : null;
  const trips = listTrips(cityId);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-4xl">Delivery trips</h1>
        <a className="text-sm font-semibold underline" href="/admin/dispatch">Dispatch</a>
      </div>
      {query.ok ? <p className="text-sm">{query.ok}</p> : null}
      {query.error ? <p className="text-sm text-bad">{query.error}</p> : null}
      {!engineOn ? <p className="text-sm text-steel">The distance fee engine is off. Trips can be grouped after godown coordinates are set and the engine is turned on. Auto-dispatch is unchanged.</p> : null}
      {cityId && engineEnableBlockReason(cityId) ? <p className="text-sm text-bad">{engineEnableBlockReason(cityId)}</p> : null}
      {settings?.provisional && engineOn ? <p className="text-sm">Estimated rate. Provisional vehicle fares are in use. No loading or waiting charges.</p> : null}
      <form method="get" className="flex flex-wrap gap-2">
        <select name="cityId" defaultValue={String(cityId)} className="h-11 rounded-lg border border-line px-2">
          {cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
        </select>
        <input name="orders" defaultValue={selected.join(",")} placeholder="Order ids in stop order" className="h-11 min-w-64 rounded-lg border border-line px-2" />
        <button className="h-11 rounded-lg border border-line px-3 text-sm">Preview fees</button>
      </form>
      <section className="rounded-2xl border border-line bg-white p-3 text-sm">
        <h2 className="font-semibold">Open orders</h2>
        {openOrders.map((order) => (
          <p key={order.id}>
            {order.number} · {order.pincode} · {(order.loadGrams / 1000).toFixed(1)} kg · {isVehicle(order.vehicleClass) ? FARE_VEHICLE_LABELS[order.vehicleClass] : order.vehicleClass || "unplanned"}
            {order.estimated ? " · vehicle choice estimated" : ""} · {formatInr(order.deliveryPaise)} · {order.status}
          </p>
        ))}
      </section>
      {preview && preview.ok ? (
        <section className="rounded-2xl border border-line bg-white p-3 text-sm">
          <h2 className="font-semibold">Preview · {FARE_VEHICLE_LABELS[preview.vehicleClass]} · {preview.tripKm} km · trip fare {formatInr(preview.tripFarePaise)}</h2>
          {preview.stops.map((stop) => (
            <p key={stop.orderId}>Stop {stop.stopOrder} · order {stop.orderId} · leg {stop.legKm} km · quoted {formatInr(stop.quotedPaise)} · share {formatInr(stop.sharePaise)} · final {formatInr(stop.finalPaise)}</p>
          ))}
        </section>
      ) : null}
      {preview && !preview.ok ? <p className="text-sm text-bad">{preview.error}</p> : null}
      <form action={createDeliveryTrip} className="flex flex-wrap gap-2">
        <input type="hidden" name="cityId" value={cityId} />
        <input name="orderIds" defaultValue={selected.join(",")} placeholder="Order ids in stop order" className="h-11 min-w-64 rounded-lg border border-line px-2" />
        <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Save trip</button>
      </form>
      {trips.map((trip) => (
        <article key={String(trip.id)} className="space-y-2 rounded-2xl border border-line bg-white p-3 text-sm">
          <p className="font-semibold">Trip {String(trip.id)} · {String(trip.status)} · {String(trip.vehicleClass)} · {formatInr(Number(trip.tripFarePaise || 0))}</p>
          {(trip.stops as { orderId: number; stopOrder: number; finalPaise: number; adjustmentPaise: number }[]).map((stop) => (
            <p key={stop.orderId}>Stop {stop.stopOrder} · order {stop.orderId} · final {formatInr(stop.finalPaise)} · adjustment {formatInr(stop.adjustmentPaise)}</p>
          ))}
          {trip.status !== "finalized" ? (
            <form action={finalizeDeliveryTrip}>
              <input type="hidden" name="tripId" value={String(trip.id)} />
              <button className="h-11 rounded-lg bg-amber px-3 text-sm font-semibold text-navy">Finalise trip</button>
            </form>
          ) : null}
        </article>
      ))}
    </div>
  );
}
