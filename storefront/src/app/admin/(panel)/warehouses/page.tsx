import { adjustWarehouseStock, saveWarehouse } from "@/lib/actions/phase2";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";

export const dynamic = "force-dynamic";

const field = "h-11 rounded-lg border border-line px-2";

export default async function WarehousesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("cities.manage");
  const query = await searchParams;
  const sqlite = getSqlite();
  const cities = sqlite.prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  const warehouses = sqlite.prepare(
    `SELECT w.*, c.name as city_name FROM warehouses w JOIN cities c ON c.id = w.city_id ORDER BY c.name, w.name`,
  ).all() as Record<string, string | number | null>[];
  const low = sqlite.prepare(
    `SELECT COALESCE(s.name, st.name, 'Store') as warehouse, p.name as product,
            CASE WHEN i.qty - COALESCE(i.quarantine_qty, 0) > 0 THEN i.qty - COALESCE(i.quarantine_qty, 0) ELSE 0 END as qty,
            5 as threshold
     FROM inventory i
     JOIN variants v ON v.id = i.variant_id
     JOIN products p ON p.id = v.product_id
     JOIN stores st ON st.id = i.store_id
     LEFT JOIN ops_warehouses s ON s.store_id = st.id
     WHERE (i.qty - COALESCE(i.quarantine_qty, 0)) <= 5
     ORDER BY qty LIMIT 12`,
  ).all() as { warehouse: string; product: string; qty: number; threshold: number }[];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Warehouses</h1>
      {query.ok ? <p className="text-sm">{query.ok}</p> : null}
      {query.error ? <p className="text-sm text-bad">{query.error}</p> : null}
      <p className="text-sm text-steel">Godowns are tied to a city. Pincodes and zones decide which one fulfills an order. Nothing here is Lucknow-only.</p>
      {low.length ? (
        <section className="rounded-2xl border border-line bg-white p-3 text-sm">
          <h2 className="font-semibold">Low stock</h2>
          {low.map((row) => <p key={`${row.warehouse}${row.product}`}>{row.warehouse}: {row.product} · {row.qty} (alert {row.threshold})</p>)}
        </section>
      ) : null}
      {warehouses.map((warehouse) => (
        <form key={String(warehouse.id)} action={saveWarehouse} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-3">
          <input type="hidden" name="id" value={String(warehouse.id)} />
          <input name="name" defaultValue={String(warehouse.name)} className={field} />
          <input name="code" defaultValue={String(warehouse.code)} className={field} />
          <select name="cityId" defaultValue={String(warehouse.city_id)} className={field}>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
          <input name="address" defaultValue={String(warehouse.address)} className={`md:col-span-2 ${field}`} />
          <input name="lat" defaultValue={warehouse.lat == null ? "" : String(warehouse.lat)} placeholder="Lat" className={field} />
          <input name="lon" defaultValue={warehouse.lon == null ? "" : String(warehouse.lon)} placeholder="Lon" className={field} />
          <input name="pincodes" defaultValue={String(warehouse.pincodes)} placeholder="Pincodes, comma separated" className={field} />
          <input name="zones" defaultValue={String(warehouse.zones)} placeholder="Zones" className={field} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={Boolean(warehouse.active)} /> Active</label>
          <button className="h-11 rounded-lg bg-navy text-sm text-white">Save godown</button>
        </form>
      ))}
      <form action={saveWarehouse} className="grid gap-2 md:grid-cols-2">
        <h2 className="md:col-span-2 font-semibold">Add a godown</h2>
        <select name="cityId" className={field}>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
        <input name="name" required placeholder="Name" className={field} />
        <input name="code" required placeholder="Code" className={field} />
        <input name="address" placeholder="Address" className={field} />
        <input name="lat" placeholder="Latitude" className={field} />
        <input name="lon" placeholder="Longitude" className={field} />
        <input name="pincodes" placeholder="Covered pincodes" className={field} />
        <input name="zones" placeholder="Zones" className={field} />
        <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Add warehouse</button>
      </form>
      <form action={adjustWarehouseStock} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-4">
        <h2 className="md:col-span-4 font-semibold">Set warehouse stock</h2>
        <select name="warehouseId" className={field}>{warehouses.map((warehouse) => <option key={String(warehouse.id)} value={String(warehouse.id)}>{warehouse.code}</option>)}</select>
        <input name="sku" placeholder="SKU" className={field} />
        <input name="stockQty" placeholder="Stock qty" className={field} />
        <input name="threshold" placeholder="Low stock alert" defaultValue="5" className={field} />
        <button className="h-11 rounded-lg bg-navy text-sm text-white">Save stock</button>
      </form>
    </div>
  );
}
