import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { adjustWarehouseStock, saveWarehouse } from "@/lib/actions/phase2";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";

export const dynamic = "force-dynamic";

const field = "h-11 rounded-lg border border-line px-2";

export default async function WarehousesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("cities.manage");
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const sqlite = getSqlite();
  const cities = sqlite.prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const warehouses = sqlite.prepare(
    `SELECT w.*, c.name as city_name FROM warehouses w JOIN cities c ON c.id = w.city_id ORDER BY c.name, w.name`,
  ).all() as Record<string, string | number | null>[];
  const low = sqlite.prepare(
    `SELECT w.name as warehouse, p.name as product, i.stock_qty as qty, i.low_stock_threshold as threshold
     FROM warehouse_inventory i JOIN warehouses w ON w.id = i.warehouse_id JOIN products p ON p.id = i.product_id
     WHERE i.stock_qty <= i.low_stock_threshold ORDER BY i.stock_qty LIMIT 12`,
  ).all() as { warehouse: string; product: string; qty: number; threshold: number }[];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_nav_warehouses" /></h1>
      {query.ok ? <p className="text-sm">{adminFlash(lang, query.ok)}</p> : null}
      {query.error ? <p className="text-sm text-bad">{adminFlash(lang, query.error)}</p> : null}
      <p className="text-sm text-steel"><Tx k="admin_wh_help" /></p>
      {low.length ? (
        <section className="rounded-2xl border border-line bg-white p-3 text-sm">
          <h2 className="font-semibold"><Tx k="admin_low_stock_title" /></h2>
          {low.map((row) => <p key={`${row.warehouse}${row.product}`}>{row.warehouse}: {row.product} · {row.qty} ({t(lang, "admin_alert_n", { n: row.threshold })})</p>)}
        </section>
      ) : null}
      {warehouses.map((warehouse) => (
        <form key={String(warehouse.id)} action={saveWarehouse} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-3">
          <input type="hidden" name="id" value={String(warehouse.id)} />
          <input name="name" defaultValue={String(warehouse.name)} className={field} />
          <input name="code" defaultValue={String(warehouse.code)} className={field} />
          <select name="cityId" defaultValue={String(warehouse.city_id)} className={field}>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
          <input name="address" defaultValue={String(warehouse.address)} className={`md:col-span-2 ${field}`} />
          <input name="lat" defaultValue={warehouse.lat == null ? "" : String(warehouse.lat)} placeholder={t(lang, "admin_latitude")} className={field} />
          <input name="lon" defaultValue={warehouse.lon == null ? "" : String(warehouse.lon)} placeholder={t(lang, "admin_longitude")} className={field} />
          <input name="pincodes" defaultValue={String(warehouse.pincodes)} placeholder={t(lang, "admin_pins_csv_ph")} className={field} />
          <input name="zones" defaultValue={String(warehouse.zones)} placeholder={t(lang, "admin_zones")} className={field} />
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="active" defaultChecked={Boolean(warehouse.active)} /> <Tx k="admin_active" /></label>
          <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save_godown" /></button>
        </form>
      ))}
      <form action={saveWarehouse} className="grid gap-2 md:grid-cols-2">
        <h2 className="md:col-span-2 font-semibold"><Tx k="admin_add_godown" /></h2>
        <select name="cityId" className={field}>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
        <input name="name" required placeholder={t(lang, "name")} className={field} />
        <input name="code" required placeholder={t(lang, "admin_code")} className={field} />
        <input name="address" placeholder={t(lang, "admin_address")} className={field} />
        <input name="lat" placeholder={t(lang, "admin_latitude")} className={field} />
        <input name="lon" placeholder={t(lang, "admin_longitude")} className={field} />
        <input name="pincodes" placeholder={t(lang, "admin_covered_pins")} className={field} />
        <input name="zones" placeholder={t(lang, "admin_zones")} className={field} />
        <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_add_warehouse" /></button>
      </form>
      <form action={adjustWarehouseStock} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-4">
        <h2 className="md:col-span-4 font-semibold"><Tx k="admin_set_wh_stock" /></h2>
        <select name="warehouseId" className={field}>{warehouses.map((warehouse) => <option key={String(warehouse.id)} value={String(warehouse.id)}>{warehouse.code}</option>)}</select>
        <input name="sku" placeholder="SKU" className={field} />
        <input name="stockQty" placeholder={t(lang, "admin_stock_qty")} className={field} />
        <input name="threshold" placeholder={t(lang, "admin_low_alert")} defaultValue="5" className={field} />
        <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save_stock" /></button>
      </form>
    </div>
  );
}
