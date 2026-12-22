import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { adminFlash, adminVehicle } from "@/components/admin-ui";
import { saveCity } from "@/lib/actions/admin";
import { importPincodes, removeSlab, removeSlot, saveLegal, savePincodeRow, saveSlab, saveSlot, togglePincodeRow } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr } from "@/lib/money";
import { parseEtaConfig } from "@/lib/travel-eta";
import { VEHICLES } from "@/lib/fleet";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";

export default async function CityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("cities.manage");
  const { id } = await params;
  const { ok } = await searchParams;
  const lang = await readStaffLang("admin");
  const city = getSqlite().prepare("SELECT * FROM cities WHERE id = ?").get(Number(id)) as Record<string, number | string | null> | undefined;
  if (!city) notFound();
  const pins = getSqlite().prepare("SELECT code, distance_km as km, eta_minutes as eta, enabled FROM pincodes WHERE city_id = ? ORDER BY code").all(city.id) as { code: string; km: number; eta: number | null; enabled: number }[];
  const slabs = getSqlite().prepare("SELECT id, basis, min_value as minValue, max_value as maxValue, fee_paise as fee, enabled FROM delivery_fee_slabs WHERE city_id = ? ORDER BY id").all(city.id) as { id: number; basis: string; minValue: number; maxValue: number | null; fee: number; enabled: number }[];
  const slots = getSqlite().prepare("SELECT id, name, start_time as start, end_time as end, fee_paise as fee, enabled FROM delivery_slots WHERE city_id = ? ORDER BY id").all(city.id) as { id: number; name: string; start: string; end: string; fee: number; enabled: number }[];
  const field = "h-11 rounded-lg border border-line px-2";
  const rupee = (value: number | string | null) => (Number(value || 0) / 100).toString();
  const eta = parseEtaConfig(String(city.eta_config || ""));
  const basisLabel = (basis: string) => basis === "order_value" ? t(lang, "admin_order_value") : basis === "weight" ? t(lang, "admin_weight_g") : t(lang, "admin_distance_km");
  return (
    <div className="space-y-6">
    <form action={saveCity} className="max-w-xl space-y-3">
      <h1 className="display text-4xl font-semibold">{city.name}</h1>
      {ok ? <p className="text-sm">{adminFlash(lang, ok)}</p> : null}
      <input type="hidden" name="id" value={String(city.id)} />
      <label className="flex gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked={Boolean(city.enabled)} /> <Tx k="admin_city_live" /></label>
      <input name="min_order" defaultValue={rupee(city.min_order_paise)} className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="delivery_base" defaultValue={rupee(city.delivery_base_paise)} className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="free_above" defaultValue={city.free_delivery_above_paise ? rupee(city.free_delivery_above_paise) : ""} placeholder={t(lang, "admin_free_above")} className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="per_km" defaultValue={rupee(city.per_km_paise)} placeholder={t(lang, "admin_per_km")} className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="included_km" defaultValue={String(city.included_km)} placeholder={t(lang, "admin_included_km")} className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="per_kg" defaultValue={rupee(city.per_kg_paise)} placeholder={t(lang, "admin_per_kg")} className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="surge" defaultValue={String(city.surge_percent)} placeholder={t(lang, "admin_surge")} className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="timing" defaultValue={String(city.delivery_time_text)} className="h-11 w-full rounded-lg border border-line px-3" />
      <input name="radius" defaultValue={String(city.service_radius_km)} className="h-11 w-full rounded-lg border border-line px-3" />
      <label className="block text-sm font-medium"><Tx k="admin_pins_help" />
        <textarea name="pincodes" defaultValue={pins.map((pin) => (pin.eta ? `${pin.code},${pin.km},${pin.eta}` : `${pin.code},${pin.km}`)).join("\n")} className="mt-1 min-h-48 w-full rounded-lg border border-line p-3 font-normal" />
      </label>
      <fieldset className="space-y-2 rounded-xl border border-line p-3">
        <legend className="px-1 text-sm font-medium"><Tx k="admin_rider_eta" /></legend>
        <p className="text-xs text-steel"><Tx k="admin_eta_help" /></p>
        {VEHICLES.map((vehicle) => (
          <div key={vehicle} className="grid grid-cols-2 gap-2">
            <label className="text-sm font-medium">{t(lang, "admin_speed", { vehicle: adminVehicle(lang, vehicle) })}
              <input name={`speed_${vehicle}`} defaultValue={String(eta.speeds[vehicle])} className="mt-1 h-11 w-full rounded-lg border border-line px-2" />
            </label>
            <label className="text-sm font-medium"><Tx k="admin_loading_min" />
              <input name={`load_${vehicle}`} defaultValue={String(eta.loading[vehicle])} className="mt-1 h-11 w-full rounded-lg border border-line px-2" />
            </label>
          </div>
        ))}
      </fieldset>
      <button className="h-11 rounded-lg bg-coral-dk px-4 font-medium text-white"><Tx k="admin_save_city" /></button>
    </form>
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold"><Tx k="admin_pincodes" /></h2>
        <div className="flex gap-3 text-sm font-medium">
          <a className="underline" href={`/admin/cities/${city.id}/pincodes/export?format=csv`}><Tx k="admin_csv" /></a>
          <a className="underline" href={`/admin/cities/${city.id}/pincodes/export?format=xlsx`}><Tx k="admin_excel" /></a>
        </div>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead><tr className="border-b border-line"><th className="p-2 font-medium"><Tx k="admin_code" /></th><th className="font-medium"><Tx k="admin_km" /></th><th className="font-medium"><Tx k="admin_eta" /></th><th className="font-medium"><Tx k="admin_on" /></th><th></th></tr></thead>
          <tbody>
            {pins.map((pin) => (
              <tr key={pin.code} className="border-b border-line">
                <td className="p-2" colSpan={5}>
                  <form action={savePincodeRow} className="grid grid-cols-2 gap-2 md:grid-cols-6">
                    <input type="hidden" name="cityId" value={String(city.id)} />
                    <input name="code" defaultValue={pin.code} className={field} />
                    <input name="distance" defaultValue={pin.km} className={field} />
                    <input name="eta" defaultValue={pin.eta ?? ""} placeholder={t(lang, "admin_eta_min")} className={field} />
                    <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked={Boolean(pin.enabled)} /> <Tx k="admin_on" /></label>
                    <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save" /></button>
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
          <button className="text-sm font-medium underline">{pin.enabled ? t(lang, "admin_turn_off_pin", { code: pin.code }) : t(lang, "admin_turn_on_pin", { code: pin.code })}</button>
        </form>
      ))}
      <form action={savePincodeRow} className="grid gap-2 md:grid-cols-5">
        <input type="hidden" name="cityId" value={String(city.id)} />
        <input name="code" required placeholder={t(lang, "admin_pincode")} className={field} />
        <input name="distance" placeholder={t(lang, "admin_km")} defaultValue="6" className={field} />
        <input name="eta" placeholder={t(lang, "admin_eta_min")} className={field} />
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked /> <Tx k="admin_on" /></label>
        <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_add_pincode" /></button>
      </form>
      <form action={importPincodes} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="cityId" value={String(city.id)} />
        <input name="file" type="file" accept=".csv,text/csv" className="text-sm" />
        <button className="h-11 rounded-lg border border-line px-3 text-sm font-medium"><Tx k="admin_import_csv" /></button>
        <p className="text-xs text-steel"><Tx k="admin_pins_csv_help" /></p>
      </form>
    </section>
    <section className="space-y-2">
      <h2 className="text-xl font-semibold"><Tx k="admin_fee_slabs" /></h2>
      <p className="text-sm text-steel"><Tx k="admin_slabs_help" /></p>
      {slabs.map((slab) => (
        <form key={slab.id} action={saveSlab} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-6">
          <input type="hidden" name="cityId" value={String(city.id)} />
          <input type="hidden" name="id" value={slab.id} />
          <select name="basis" defaultValue={slab.basis} className={field}><option value="order_value">{t(lang, "admin_order_value")}</option><option value="weight">{t(lang, "admin_weight_g")}</option><option value="distance">{t(lang, "admin_distance_km")}</option></select>
          <input name="min" defaultValue={slab.minValue} className={field} />
          <input name="max" defaultValue={slab.maxValue ?? ""} placeholder={t(lang, "admin_max_open")} className={field} />
          <input name="fee" defaultValue={slab.fee / 100} className={field} />
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked={Boolean(slab.enabled)} /> <Tx k="admin_on" /></label>
          <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white">{t(lang, "admin_save_fee", { fee: formatInr(slab.fee) })}</button>
        </form>
      ))}
      <form action={saveSlab} className="grid gap-2 md:grid-cols-6">
        <input type="hidden" name="cityId" value={String(city.id)} />
        <select name="basis" className={field}><option value="order_value">{t(lang, "admin_order_value")}</option><option value="weight">{t(lang, "admin_weight_g")}</option><option value="distance">{t(lang, "admin_distance_km")}</option></select>
        <input name="min" placeholder={t(lang, "admin_min")} className={field} />
        <input name="max" placeholder={t(lang, "admin_max")} className={field} />
        <input name="fee" placeholder={t(lang, "admin_amount_rs")} required className={field} />
        <input type="hidden" name="enabled" value="on" />
        <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_add_slab" /></button>
      </form>
      {slabs.map((slab) => (
        <form key={`del-${slab.id}`} action={removeSlab}><input type="hidden" name="cityId" value={String(city.id)} /><input type="hidden" name="id" value={slab.id} /><button className="text-sm font-medium underline">{t(lang, "admin_remove_slab", { basis: basisLabel(slab.basis) })}</button></form>
      ))}
    </section>
    <section className="space-y-2">
      <h2 className="text-xl font-semibold"><Tx k="admin_slots" /></h2>
      {slots.map((slot) => (
        <form key={slot.id} action={saveSlot} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-6">
          <input type="hidden" name="cityId" value={String(city.id)} />
          <input type="hidden" name="id" value={slot.id} />
          <input name="name" defaultValue={slot.name} className={field} />
          <input name="start" defaultValue={slot.start} className={field} />
          <input name="end" defaultValue={slot.end} className={field} />
          <input name="fee" defaultValue={slot.fee / 100} className={field} />
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked={Boolean(slot.enabled)} /> <Tx k="admin_on" /></label>
          <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save" /></button>
        </form>
      ))}
      <form action={saveSlot} className="grid gap-2 md:grid-cols-6">
        <input type="hidden" name="cityId" value={String(city.id)} />
        <input name="name" placeholder={t(lang, "admin_slot_name_ph")} required className={field} />
        <input name="start" placeholder="09:00" defaultValue="09:00" className={field} />
        <input name="end" placeholder="12:00" defaultValue="12:00" className={field} />
        <input name="fee" placeholder={t(lang, "admin_extra_rs")} defaultValue="0" className={field} />
        <input type="hidden" name="enabled" value="on" />
        <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_add_slot" /></button>
      </form>
      {slots.map((slot) => <form key={`slot-${slot.id}`} action={removeSlot}><input type="hidden" name="cityId" value={String(city.id)} /><input type="hidden" name="id" value={slot.id} /><button className="text-sm font-medium underline">{t(lang, "admin_remove_named", { name: slot.name })}</button></form>)}
    </section>
    <form action={saveLegal} className="max-w-xl space-y-2">
      <h2 className="text-xl font-semibold"><Tx k="admin_gst_legal" /></h2>
      <p className="text-sm text-steel"><Tx k="admin_legal_help" /></p>
      <input type="hidden" name="cityId" value={String(city.id)} />
      <input name="legalName" defaultValue={String(city.legal_name || "")} placeholder={t(lang, "admin_legal_name")} className={`w-full ${field}`} />
      <input name="gstin" defaultValue={String(city.gstin || "")} placeholder="GSTIN" className={`w-full ${field}`} />
      <input name="stateCode" defaultValue={String(city.state_code || "")} placeholder={t(lang, "admin_state_code")} className={`w-full ${field}`} />
      <textarea name="legalAddress" defaultValue={String(city.legal_address || "")} placeholder={t(lang, "admin_legal_address")} className="min-h-20 w-full rounded-lg border border-line p-2" />
      <button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_save_legal" /></button>
    </form>
    </div>
  );
}
