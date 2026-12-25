import { notFound } from "next/navigation";
import { saveCity } from "@/lib/actions/admin";
import { importPincodes, removeSlab, removeSlot, saveLegal, savePincodeRow, saveSlab, saveSlot, togglePincodeRow } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr } from "@/lib/money";
import { parseEtaConfig } from "@/lib/travel-eta";
import { VEHICLES, VEHICLE_LABELS } from "@/lib/fleet";
import { cityFeeSettings, deliveryFeeEngineOn, engineEnableBlockReason, FARE_VEHICLE_LABELS } from "@/lib/delivery-fee";
import { saveCityDeliveryFee } from "@/lib/actions/delivery-fee-admin";

export default async function CityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("cities.manage");
  const { id } = await params;
  const { ok } = await searchParams;
  const city = getSqlite().prepare("SELECT * FROM cities WHERE id = ?").get(Number(id)) as Record<string, number | string | null> | undefined;
  if (!city) notFound();
  const pins = getSqlite().prepare("SELECT code, distance_km as km, eta_minutes as eta, enabled FROM pincodes WHERE city_id = ? ORDER BY code").all(city.id) as { code: string; km: number; eta: number | null; enabled: number }[];
  const slabs = getSqlite().prepare("SELECT id, basis, min_value as minValue, max_value as maxValue, fee_paise as fee, enabled FROM delivery_fee_slabs WHERE city_id = ? ORDER BY id").all(city.id) as { id: number; basis: string; minValue: number; maxValue: number | null; fee: number; enabled: number }[];
  const slots = getSqlite().prepare("SELECT id, name, start_time as start, end_time as end, fee_paise as fee, enabled FROM delivery_slots WHERE city_id = ? ORDER BY id").all(city.id) as { id: number; name: string; start: string; end: string; fee: number; enabled: number }[];
  const field = "h-11 rounded-lg border border-line px-2";
  const rupee = (value: number | string | null) => (Number(value || 0) / 100).toString();
  const eta = parseEtaConfig(String(city.eta_config || ""));
  const fee = cityFeeSettings(Number(city.id));
  const engineOn = deliveryFeeEngineOn(Number(city.id));
  const engineBlock = engineEnableBlockReason(Number(city.id));
  return (
    <div className="space-y-6">
    <form action={saveCity} className="max-w-xl space-y-3">
      <h1 className="display text-4xl">{city.name}</h1>
      {ok ? <p className="text-sm">{ok}</p> : null}
      <input type="hidden" name="id" value={String(city.id)} />
      <label className="flex gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={Boolean(city.enabled)} /> City is live</label>
      <input name="min_order" defaultValue={rupee(city.min_order_paise)} className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="delivery_base" defaultValue={rupee(city.delivery_base_paise)} className="h-11 w-full rounded-lg border border-line px-3" />
      <p className="text-sm text-steel">Every order pays the delivery fee. There is no free-delivery threshold.</p>
      <input name="per_km" defaultValue={rupee(city.per_km_paise)} placeholder="₹ per extra km" className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="included_km" defaultValue={String(city.included_km)} placeholder="Included km" className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="per_kg" defaultValue={rupee(city.per_kg_paise)} placeholder="₹ per kg" className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="surge" defaultValue={String(city.surge_percent)} placeholder="Surge %" className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="timing" defaultValue={String(city.delivery_time_text)} className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="radius" defaultValue={String(city.service_radius_km)} className="h-11 w-full rounded-lg border border-line px-3" />
      <label className="block text-sm font-semibold">Pincodes, one per line: code, distance km, optional ETA minutes. Blank ETA uses the distance default (45 / 60 / 90 / 120).
        <textarea name="pincodes" defaultValue={pins.map((pin) => (pin.eta ? `${pin.code},${pin.km},${pin.eta}` : `${pin.code},${pin.km}`)).join("\n")} className="mt-1 min-h-48 w-full rounded-lg border border-line p-3 font-normal" />
      </label>
      <fieldset className="space-y-2 rounded-xl border border-line p-3">
        <legend className="px-1 text-sm font-semibold">Rider ETA for this city</legend>
        <p className="text-xs text-steel">Minutes = distance km × 1.3 ÷ speed × 60 + loading. Blank fields keep the defaults.</p>
        {VEHICLES.map((vehicle) => (
          <div key={vehicle} className="grid grid-cols-2 gap-2">
            <label className="text-sm">{VEHICLE_LABELS[vehicle]} speed km/h
              <input name={`speed_${vehicle}`} defaultValue={String(eta.speeds[vehicle])} className="mt-1 h-11 w-full rounded-lg border border-line px-2" />
            </label>
            <label className="text-sm">Loading min
              <input name={`load_${vehicle}`} defaultValue={String(eta.loading[vehicle])} className="mt-1 h-11 w-full rounded-lg border border-line px-2" />
            </label>
          </div>
        ))}
      </fieldset>
      <button className="h-11 rounded-lg bg-amber px-4 font-semibold text-navy">Save city</button>
    </form>
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-extrabold">Pincodes</h2>
        <div className="flex gap-3 text-sm">
          <a className="underline" href={`/admin/cities/${city.id}/pincodes/export?format=csv`}>CSV</a>
          <a className="underline" href={`/admin/cities/${city.id}/pincodes/export?format=xlsx`}>Excel</a>
        </div>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead><tr className="border-b border-line"><th className="p-2">Code</th><th>Km</th><th>ETA</th><th>On</th><th></th></tr></thead>
          <tbody>
            {pins.map((pin) => (
              <tr key={pin.code} className="border-b border-line">
                <td className="p-2" colSpan={5}>
                  <form action={savePincodeRow} className="grid grid-cols-2 gap-2 md:grid-cols-6">
                    <input type="hidden" name="cityId" value={String(city.id)} />
                    <input name="code" defaultValue={pin.code} className={field} />
                    <input name="distance" defaultValue={pin.km} className={field} />
                    <input name="eta" defaultValue={pin.eta ?? ""} placeholder="ETA min" className={field} />
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={Boolean(pin.enabled)} /> On</label>
                    <button className="h-11 rounded-lg bg-navy text-sm text-white">Save</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pins.map((pin) => (
        <form key={`toggle-${pin.code}`} action={togglePincodeRow}>
          <input type="hidden" name="cityId" value={String(city.id)} />
          <input type="hidden" name="code" value={pin.code} />
          <input type="hidden" name="enabled" value={pin.enabled ? "0" : "1"} />
          <button className="text-sm underline">{pin.enabled ? `Turn off ${pin.code}` : `Turn on ${pin.code}`}</button>
        </form>
      ))}
      <form action={savePincodeRow} className="grid gap-2 md:grid-cols-5">
        <input type="hidden" name="cityId" value={String(city.id)} />
        <input name="code" required placeholder="Pincode" className={field} />
        <input name="distance" placeholder="Km" defaultValue="6" className={field} />
        <input name="eta" placeholder="ETA min" className={field} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked /> On</label>
        <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Add pincode</button>
      </form>
      <form action={importPincodes} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="cityId" value={String(city.id)} />
        <input name="file" type="file" accept=".csv,text/csv" className="text-sm" />
        <button className="h-11 rounded-lg border border-line px-3 text-sm">Import CSV</button>
        <p className="text-xs text-steel">Columns: code, distance_km, eta_minutes, enabled. Existing codes in this city are updated.</p>
      </form>
    </section>
    <form action={saveCityDeliveryFee} className="max-w-xl space-y-3 rounded-2xl border border-line bg-white p-4">
      <h2 className="text-xl font-extrabold">Distance delivery fee</h2>
      <p className="text-sm text-steel">The engine stays off until godown coordinates are set. Live checkout keeps the flat city fee while the engine is off.</p>
      {fee.provisional ? <p className="text-sm">Estimated rate. These vehicle fares are provisional. No loading or waiting charges.</p> : null}
      {engineBlock ? <p className="text-sm text-bad">{engineBlock}</p> : null}
      <input type="hidden" name="cityId" value={String(city.id)} />
      <input type="hidden" name="engine_present" value="1" />
      <label className="block text-sm font-semibold">Godown latitude
        <input name="godown_lat" defaultValue={fee.godownLat ?? ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Godown longitude
        <input name="godown_lon" defaultValue={fee.godownLon ?? ""} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Margin (basis points)
        <input name="delivery_margin_bps" defaultValue={String(fee.marginBps)} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Road factor
        <input name="delivery_road_factor" defaultValue={String(fee.roadFactor)} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <label className="block text-sm font-semibold">Minimum fee ₹
        <input name="delivery_min_fee" defaultValue={String(fee.minFeePaise / 100)} className="mt-1 h-11 w-full rounded-lg border border-line px-2 font-normal" />
      </label>
      <label className="flex gap-2 text-sm"><input type="checkbox" name="delivery_round_to_rupee" defaultChecked={fee.roundToRupee} /> Round fee to the rupee</label>
      <label className="flex gap-2 text-sm"><input type="checkbox" name="delivery_rates_provisional" defaultChecked={fee.provisional} /> Rates are provisional</label>
      <label className="flex gap-2 text-sm"><input type="checkbox" name="delivery_fee_engine_enabled" defaultChecked={engineOn} disabled={Boolean(engineBlock)} /> Turn on distance fee engine</label>
      {fee.rates.map((rate) => (
        <fieldset key={rate.vehicleClass} className="grid gap-2 rounded-xl border border-line p-3 md:grid-cols-4">
          <legend className="px-1 text-sm font-semibold">{FARE_VEHICLE_LABELS[rate.vehicleClass]}</legend>
          <label className="text-sm">Base ₹<input name={`base_${rate.vehicleClass}`} defaultValue={String(rate.basePaise / 100)} className="mt-1 h-11 w-full rounded-lg border border-line px-2" /></label>
          <label className="text-sm">Included km<input name={`included_${rate.vehicleClass}`} defaultValue={String(rate.includedKm)} className="mt-1 h-11 w-full rounded-lg border border-line px-2" /></label>
          <label className="text-sm">₹ / km<input name={`perkm_${rate.vehicleClass}`} defaultValue={String(rate.perKmPaise / 100)} className="mt-1 h-11 w-full rounded-lg border border-line px-2" /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={`enabled_${rate.vehicleClass}`} defaultChecked={rate.enabled} /> On</label>
        </fieldset>
      ))}
      <button className="h-11 rounded-lg bg-amber px-4 font-semibold text-navy">Save delivery fee settings</button>
    </form>
    <section className="space-y-2">
      <h2 className="text-xl font-extrabold">Delivery fee slabs</h2>
      <p className="text-sm text-steel">Used at checkout when at least one slab matches. Otherwise the city base, per km, and per kg defaults stay in charge. Order value is in paise, weight in grams, distance in km.</p>
      {slabs.map((slab) => (
        <form key={slab.id} action={saveSlab} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-6">
          <input type="hidden" name="cityId" value={String(city.id)} />
          <input type="hidden" name="id" value={slab.id} />
          <select name="basis" defaultValue={slab.basis} className={field}><option value="order_value">Order value (paise)</option><option value="weight">Weight (grams)</option><option value="distance">Distance (km)</option></select>
          <input name="min" defaultValue={slab.minValue} className={field} />
          <input name="max" defaultValue={slab.maxValue ?? ""} placeholder="Max, blank = open" className={field} />
          <input name="fee" defaultValue={slab.fee / 100} className={field} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={Boolean(slab.enabled)} /> On</label>
          <button className="h-11 rounded-lg bg-navy text-sm text-white">Save {formatInr(slab.fee)}</button>
        </form>
      ))}
      <form action={saveSlab} className="grid gap-2 md:grid-cols-6">
        <input type="hidden" name="cityId" value={String(city.id)} />
        <select name="basis" className={field}><option value="order_value">Order value (paise)</option><option value="weight">Weight (grams)</option><option value="distance">Distance (km)</option></select>
        <input name="min" placeholder="Min" className={field} />
        <input name="max" placeholder="Max" className={field} />
        <input name="fee" placeholder="Fee ₹" required className={field} />
        <input type="hidden" name="enabled" value="on" />
        <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Add slab</button>
      </form>
      {slabs.map((slab) => (
        <form key={`del-${slab.id}`} action={removeSlab}><input type="hidden" name="cityId" value={String(city.id)} /><input type="hidden" name="id" value={slab.id} /><button className="text-sm underline">Remove {slab.basis} slab</button></form>
      ))}
    </section>
    <section className="space-y-2">
      <h2 className="text-xl font-extrabold">Delivery slots</h2>
      {slots.map((slot) => (
        <form key={slot.id} action={saveSlot} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-6">
          <input type="hidden" name="cityId" value={String(city.id)} />
          <input type="hidden" name="id" value={slot.id} />
          <input name="name" defaultValue={slot.name} className={field} />
          <input name="start" defaultValue={slot.start} className={field} />
          <input name="end" defaultValue={slot.end} className={field} />
          <input name="fee" defaultValue={slot.fee / 100} className={field} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={Boolean(slot.enabled)} /> On</label>
          <button className="h-11 rounded-lg bg-navy text-sm text-white">Save</button>
        </form>
      ))}
      <form action={saveSlot} className="grid gap-2 md:grid-cols-6">
        <input type="hidden" name="cityId" value={String(city.id)} />
        <input name="name" placeholder="Express / Morning" required className={field} />
        <input name="start" placeholder="09:00" defaultValue="09:00" className={field} />
        <input name="end" placeholder="12:00" defaultValue="12:00" className={field} />
        <input name="fee" placeholder="Extra ₹" defaultValue="0" className={field} />
        <input type="hidden" name="enabled" value="on" />
        <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Add slot</button>
      </form>
      {slots.map((slot) => <form key={`slot-${slot.id}`} action={removeSlot}><input type="hidden" name="cityId" value={String(city.id)} /><input type="hidden" name="id" value={slot.id} /><button className="text-sm underline">Remove {slot.name}</button></form>)}
    </section>
    <form action={saveLegal} className="max-w-xl space-y-2">
      <h2 className="text-xl font-extrabold">GST legal details</h2>
      <p className="text-sm text-steel">Optional. Invoices and the GST report use these, then the store, then the global settings.</p>
      <input type="hidden" name="cityId" value={String(city.id)} />
      <input name="legalName" defaultValue={String(city.legal_name || "")} placeholder="Legal name" className={`w-full ${field}`} />
      <input name="gstin" defaultValue={String(city.gstin || "")} placeholder="GSTIN" className={`w-full ${field}`} />
      <input name="stateCode" defaultValue={String(city.state_code || "")} placeholder="State code" className={`w-full ${field}`} />
      <textarea name="legalAddress" defaultValue={String(city.legal_address || "")} placeholder="Legal address" className="min-h-20 w-full rounded-lg border border-line p-2" />
      <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Save legal details</button>
    </form>
    </div>
  );
}
