import { notFound } from "next/navigation";
import { saveCity } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { parseEtaConfig } from "@/lib/travel-eta";
import { VEHICLES, VEHICLE_LABELS } from "@/lib/fleet";

export default async function CityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("cities.manage");
  const { id } = await params;
  const { ok } = await searchParams;
  const city = getSqlite().prepare("SELECT * FROM cities WHERE id = ?").get(Number(id)) as Record<string, number | string | null> | undefined;
  if (!city) notFound();
  const pins = getSqlite().prepare("SELECT code, distance_km as km, eta_minutes as eta FROM pincodes WHERE city_id = ? ORDER BY code").all(city.id) as { code: string; km: number; eta: number | null }[];
  const rupee = (value: number | string | null) => (Number(value || 0) / 100).toString();
  const eta = parseEtaConfig(String(city.eta_config || ""));
  return (
    <form action={saveCity} className="max-w-xl space-y-3">
      <h1 className="display text-4xl">{city.name}</h1>
      {ok ? <p className="text-sm">{ok}</p> : null}
      <input type="hidden" name="id" value={String(city.id)} />
      <label className="flex gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={Boolean(city.enabled)} /> City is live</label>
      <input name="min_order" defaultValue={rupee(city.min_order_paise)} className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="delivery_base" defaultValue={rupee(city.delivery_base_paise)} className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="free_above" defaultValue={city.free_delivery_above_paise ? rupee(city.free_delivery_above_paise) : ""} placeholder="Free delivery above ₹" className="h-11 w-full rounded-lg border border-line px-3" />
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
  );
}
