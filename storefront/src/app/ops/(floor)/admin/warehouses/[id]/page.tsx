import { notFound } from "next/navigation";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { listAdminLocations, listAdminWarehouses, listCities, listStoresForCity } from "@/lib/ops/admin";
import {
  createLocationAction,
  runWarehouseSyncAction,
  updateLocationAction,
  updateWarehouseAction,
  updateWarehouseFulfilmentAction,
} from "@/lib/ops/admin-actions";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || "" : value || "";
}

export default async function WarehouseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireOps("admin.view");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const warehouse = listAdminWarehouses().find((row) => row.id === Number(id));
  if (!warehouse) notFound();
  const query = await searchParams;
  const canEdit = opsCan(session.role, "admin");
  const locations = listAdminLocations(warehouse.id);
  const racks = locations.filter((row) => row.kind === "rack");
  const cityRows = listCities();
  const storeRows = listStoresForCity(warehouse.cityId);
  const linkedStore = storeRows.find((store) => store.id === warehouse.storeId);
  return (
    <PageMain>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl font-extrabold">{warehouse.code}</h1>
          <p className="text-xl">
            {warehouse.name} · {warehouse.cityName}
          </p>
        </div>
        <TapLink href="/ops/admin/warehouses">List</TapLink>
      </div>
      <ErrorBanner message={opsErrorText(one(query.error))} />
      {one(query.ok) === "sync" ? <p className="text-xl font-bold">Sync ho gaya. {one(query.synced) || 0} product ka website stock badla.</p> : null}
      {one(query.ok) === "fulfilment" ? <p className="text-xl font-bold">Save ho gaya. {one(query.synced) || 0} product ka website stock badla.</p> : null}
      {one(query.ok) && one(query.ok) !== "sync" && one(query.ok) !== "fulfilment" ? <p className="text-xl font-bold">Save ho gaya.</p> : null}

      <section className="space-y-3 rounded-2xl border-2 border-black bg-white p-4">
        <h2 className="text-2xl font-extrabold">Website orders aur stock</h2>
        <p className="text-lg">
          Store: <b>{linkedStore ? linkedStore.name : "link nahi"}</b> · Website stock sync: <b>{warehouse.stockSync ? "ON" : "OFF"}</b>
        </p>
        <p className="text-base">
          Store link karne par us store ke naye orders yahan pick ke liye aayenge aur stock reserve hoga. Sync ON karne par jin items ka is warehouse mein ledger hai (GRN/transfer), unka website stock = on hand − reserved ho jayega. Baaki items ka website stock waisa hi rahega.
        </p>
        {canEdit ? (
          <form action={updateWarehouseFulfilmentAction} className="space-y-3">
            <input type="hidden" name="warehouseId" value={warehouse.id} />
            <label className="block text-xl font-bold">
              Store ({warehouse.cityName})
              <select name="storeId" defaultValue={warehouse.storeId ?? 0} className="mt-1 h-14 w-full rounded-2xl border-2 border-black bg-white px-3 text-xl font-bold">
                <option value={0}>Koi store nahi</option>
                {storeRows.map((store) => (
                  <option key={store.id} value={store.id}>
                    {store.name}
                    {store.enabled ? "" : " (band)"}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-h-14 items-center gap-3 text-xl font-bold">
              <input type="checkbox" name="stockSync" value="1" defaultChecked={warehouse.stockSync} className="h-7 w-7" />
              Website stock sync ON
            </label>
            <button className={tapClass("primary", "h-14 w-full")}>Save</button>
          </form>
        ) : null}
        {canEdit && warehouse.stockSync ? (
          <form action={runWarehouseSyncAction}>
            <input type="hidden" name="warehouseId" value={warehouse.id} />
            <button className={tapClass("ghost", "h-14 w-full")}>Abhi sync karo</button>
          </form>
        ) : null}
      </section>

      {canEdit ? (
        <form action={updateWarehouseAction} className="space-y-3 rounded-2xl border-2 border-black bg-white p-4">
          <input type="hidden" name="warehouseId" value={warehouse.id} />
          <label className="block text-xl font-bold">
            City
            <select name="cityId" defaultValue={warehouse.cityId} className="mt-1 h-14 w-full rounded-2xl border-2 border-black bg-white px-3 text-xl font-bold">
              {cityRows.map((city) => (
                <option key={city.id} value={city.id}>
                  {city.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xl font-bold">
            Code
            <input name="code" defaultValue={warehouse.code} className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-2xl font-bold uppercase" />
          </label>
          <label className="block text-xl font-bold">
            Naam
            <input name="name" defaultValue={warehouse.name} className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-2xl font-bold" />
          </label>
          <label className="flex min-h-14 items-center gap-3 text-xl font-bold">
            <input type="checkbox" name="active" value="1" defaultChecked={warehouse.active} className="h-7 w-7" />
            Active
          </label>
          <button className={tapClass("primary", "h-14 w-full")}>Warehouse save</button>
        </form>
      ) : (
        <p className="text-xl">{warehouse.active ? "Active" : "Band"}</p>
      )}

      <section className="space-y-3">
        <h2 className="text-2xl font-extrabold">Racks aur bins</h2>
        <p className="text-lg">Chhota sort number pehle pick hota hai.</p>
        {!locations.length ? <p className="text-xl">Abhi koi rack nahi.</p> : null}
        {locations.map((location) => {
          const parent = racks.find((rack) => rack.id === location.parentId);
          return (
            <article key={location.id} className="space-y-3 rounded-2xl border-2 border-black bg-white p-4">
              <p className="text-xl font-extrabold">
                {location.kind === "rack" ? "Rack" : "Bin"} {location.code}
                {parent ? ` · ${parent.code}` : ""} · sort {location.sortKey}
                {location.active ? "" : " · band"}
              </p>
              {canEdit ? (
                <div className="space-y-2">
                  <form action={updateLocationAction} className="space-y-2">
                    <input type="hidden" name="warehouseId" value={warehouse.id} />
                    <input type="hidden" name="locationId" value={location.id} />
                    <div className="grid grid-cols-2 gap-2">
                      <input name="code" defaultValue={location.code} aria-label="Code" className="h-14 rounded-2xl border-2 border-black px-3 text-xl font-bold uppercase" />
                      <input name="name" defaultValue={location.name} aria-label="Naam" className="h-14 rounded-2xl border-2 border-black px-3 text-xl font-bold" />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="text-xl font-bold">
                        Sort
                        <input name="sortKey" type="number" min={0} max={100000} defaultValue={location.sortKey} className="ml-2 h-14 w-28 rounded-2xl border-2 border-black px-3 text-2xl font-bold" />
                      </label>
                      <label className="flex min-h-14 items-center gap-2 px-2 text-xl font-bold">
                        <input type="checkbox" name="active" value="1" defaultChecked={location.active} className="h-7 w-7" />
                        Active
                      </label>
                      <button className={tapClass("primary", "h-14")}>Save</button>
                    </div>
                  </form>
                  <div className="flex gap-2">
                    <form action={updateLocationAction}>
                      <input type="hidden" name="warehouseId" value={warehouse.id} />
                      <input type="hidden" name="locationId" value={location.id} />
                      <input type="hidden" name="code" value={location.code} />
                      <input type="hidden" name="name" value={location.name} />
                      <input type="hidden" name="sortKey" value={Math.max(0, location.sortKey - 1)} />
                      {location.active ? <input type="hidden" name="active" value="1" /> : null}
                      <button className={tapClass("ghost", "h-14 w-14 text-3xl")}>−</button>
                    </form>
                    <form action={updateLocationAction}>
                      <input type="hidden" name="warehouseId" value={warehouse.id} />
                      <input type="hidden" name="locationId" value={location.id} />
                      <input type="hidden" name="code" value={location.code} />
                      <input type="hidden" name="name" value={location.name} />
                      <input type="hidden" name="sortKey" value={Math.min(100000, location.sortKey + 1)} />
                      {location.active ? <input type="hidden" name="active" value="1" /> : null}
                      <button className={tapClass("ghost", "h-14 w-14 text-3xl")}>+</button>
                    </form>
                  </div>
                </div>
              ) : (
                <p className="text-lg font-semibold">{location.name}</p>
              )}
            </article>
          );
        })}
      </section>

      {canEdit ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <form action={createLocationAction} className="space-y-2 rounded-2xl border-2 border-black bg-white p-4">
            <h2 className="text-2xl font-extrabold">Naya rack</h2>
            <input type="hidden" name="warehouseId" value={warehouse.id} />
            <input type="hidden" name="kind" value="rack" />
            <input name="code" placeholder="Code" aria-label="Rack code" className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold uppercase" />
            <input name="name" placeholder="Naam" aria-label="Rack naam" className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold" />
            <input name="sortKey" type="number" min={0} defaultValue={((racks.at(-1)?.sortKey || 0) + 10)} aria-label="Sort" className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold" />
            <button className={tapClass("primary", "h-14 w-full")}>Rack add</button>
          </form>
          <form action={createLocationAction} className="space-y-2 rounded-2xl border-2 border-black bg-white p-4">
            <h2 className="text-2xl font-extrabold">Naya bin</h2>
            <input type="hidden" name="warehouseId" value={warehouse.id} />
            <input type="hidden" name="kind" value="bin" />
            <select name="parentId" aria-label="Rack" className="h-14 w-full rounded-2xl border-2 border-black bg-white px-3 text-xl font-bold">
              {racks.map((rack) => (
                <option key={rack.id} value={rack.id}>
                  {rack.code}
                </option>
              ))}
            </select>
            <input name="code" placeholder="Code" aria-label="Bin code" className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold uppercase" />
            <input name="name" placeholder="Naam" aria-label="Bin naam" className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold" />
            <input name="sortKey" type="number" min={0} defaultValue={10} aria-label="Sort" className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold" />
            <button className={tapClass("primary", "h-14 w-full")} disabled={!racks.length}>
              Bin add
            </button>
          </form>
        </div>
      ) : null}
    </PageMain>
  );
}
