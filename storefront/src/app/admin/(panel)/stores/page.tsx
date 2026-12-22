import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { copyStock, saveStore } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";

export default async function StoresPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("stores.read");
  const { ok } = await searchParams;
  const lang = await readStaffLang("admin");
  const cities = getSqlite().prepare("SELECT id, name FROM cities").all() as { id: number; name: string }[];
  const stores = getSqlite().prepare("SELECT * FROM stores ORDER BY name").all() as Record<string, string | number>[];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_dark_stores" /></h1>
      {ok ? <p className="text-sm">{adminFlash(lang, ok)}</p> : null}
      {stores.map((store) => (
        <form key={String(store.id)} action={saveStore} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-3">
          <input type="hidden" name="id" value={String(store.id)} />
          <input name="name" defaultValue={String(store.name)} className="h-11 rounded-lg border border-line px-2" />
          <select name="cityId" defaultValue={String(store.city_id)} className="h-11 rounded-lg border border-line px-2">{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
          <input name="phone" defaultValue={String(store.phone)} className="h-11 rounded-lg border border-line px-2" />
          <input name="address" defaultValue={String(store.address)} className="h-11 rounded-lg border border-line px-2 md:col-span-2" />
          <input name="legalName" defaultValue={String(store.legal_name || "")} placeholder={t(lang, "admin_legal_name")} className="h-11 rounded-lg border border-line px-2" />
          <input name="gstin" defaultValue={String(store.gstin || "")} placeholder="GSTIN" className="h-11 rounded-lg border border-line px-2" />
          <input name="stateCode" defaultValue={String(store.state_code || "")} placeholder={t(lang, "admin_state_code")} className="h-11 rounded-lg border border-line px-2" />
          <input name="legalAddress" defaultValue={String(store.legal_address || "")} placeholder={t(lang, "admin_legal_address")} className="h-11 rounded-lg border border-line px-2 md:col-span-2" />
          <input name="opens" defaultValue={String(store.opens_at)} className="h-11 rounded-lg border border-line px-2" />
          <input name="closes" defaultValue={String(store.closes_at)} className="h-11 rounded-lg border border-line px-2" />
          <input name="radius" defaultValue={String(store.radius_km)} className="h-11 rounded-lg border border-line px-2" />
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked={Boolean(store.enabled)} /> <Tx k="admin_open" /></label>
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="dark" defaultChecked={Boolean(store.is_dark_store)} /> <Tx k="admin_dark_store" /></label>
          <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save_store" /></button>
        </form>
      ))}
      {stores.map((store) => (
        <form key={`copy-${store.id}`} action={copyStock} className="text-sm">
          <input type="hidden" name="storeId" value={String(store.id)} />
          <button className="font-medium text-navy underline">{t(lang, "admin_copy_stock", { name: store.name })}</button>
        </form>
      ))}
      <form action={saveStore} className="grid gap-2 md:grid-cols-2">
        <input name="name" placeholder={t(lang, "admin_new_store")} required className="h-11 rounded-lg border border-line px-2" />
        <select name="cityId" className="h-11 rounded-lg border border-line px-2">{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
        <input name="address" placeholder={t(lang, "admin_address")} className="h-11 rounded-lg border border-line px-2" />
        <input type="hidden" name="enabled" value="on" />
        <input type="hidden" name="dark" value="on" />
        <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_add_store" /></button>
      </form>
    </div>
  );
}
