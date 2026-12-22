import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { listAdminLocations, listAdminWarehouses, listCities, listStoresForCity } from "@/lib/ops/admin";
import {
  createLocationAction,
  updateLocationAction,
  updateWarehouseAction,
  updateWarehouseFulfilmentAction,
} from "@/lib/ops/admin-actions";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";
import { translateFlash } from "@/lib/i18n/flash";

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
  const lang = await readStaffLang("ops");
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
  const ok = one(query.ok);
  return (
    <PageMain>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{warehouse.code}</h1>
          <p className="text-base">
            {warehouse.name} · {warehouse.cityName}
          </p>
        </div>
        <TapLink href="/ops/admin/warehouses"><Tx k="ops_list" /></TapLink>
      </div>
      <ErrorBanner message={opsErrorText(one(query.error), lang)} />
      {ok ? <p className="text-base font-medium">{translateFlash(lang, ok)}</p> : null}

      <section className="space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-xl font-semibold"><Tx k="ops_site_store" /></h2>
        <p className="text-base">
          {t(lang, "ops_store_for", { city: warehouse.cityName })}: <b>{linkedStore ? `${linkedStore.name} · ${warehouse.cityName}` : t(lang, "ops_unlinked")}</b>
        </p>
        <p className="text-base"><Tx k="ops_store_help" /></p>
        {canEdit ? (
          <form action={updateWarehouseFulfilmentAction} className="space-y-3">
            <input type="hidden" name="warehouseId" value={warehouse.id} />
            <label className="block text-base font-medium">
              {t(lang, "ops_store_for", { city: warehouse.cityName })}
              <select name="storeId" defaultValue={warehouse.storeId ?? 0} className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-base font-medium">
                <option value={0}>{t(lang, "ops_no_store")}</option>
                {storeRows.map((store) => (
                  <option key={store.id} value={store.id}>
                    {store.name}
                    {store.enabled ? "" : ` (${t(lang, "ops_off")})`}
                  </option>
                ))}
              </select>
            </label>
            <button className={tapClass("primary", "h-11 w-full")}><Tx k="ops_save_store" /></button>
          </form>
        ) : null}
      </section>

      {canEdit ? (
        <form action={updateWarehouseAction} className="space-y-3 rounded-xl border border-line bg-white p-4">
          <input type="hidden" name="warehouseId" value={warehouse.id} />
          <label className="block text-base font-medium">
            <Tx k="ops_city" />
            <select name="cityId" defaultValue={warehouse.cityId} className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-base font-medium">
              {cityRows.map((city) => (
                <option key={city.id} value={city.id}>
                  {city.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-base font-medium">
            <Tx k="ops_code" />
            <input name="code" defaultValue={warehouse.code} className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium uppercase" />
          </label>
          <label className="block text-base font-medium">
            <Tx k="ops_name" />
            <input name="name" defaultValue={warehouse.name} className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium" />
          </label>
          <label className="flex min-h-11 items-center gap-3 text-base font-medium">
            <input type="checkbox" name="active" value="1" defaultChecked={warehouse.active} className="h-7 w-7" />
            <Tx k="ops_active" />
          </label>
          <button className={tapClass("primary", "h-11 w-full")}><Tx k="ops_save_wh" /></button>
        </form>
      ) : (
        <p className="text-base">{warehouse.active ? t(lang, "ops_active") : t(lang, "ops_off")}</p>
      )}

      <section className="space-y-3">
        <h2 className="text-xl font-semibold"><Tx k="ops_racks" /></h2>
        <p className="text-base"><Tx k="ops_sort_help" /></p>
        {!locations.length ? <p className="text-base"><Tx k="ops_no_rack" /></p> : null}
        {locations.map((location) => {
          const parent = racks.find((rack) => rack.id === location.parentId);
          return (
            <article key={location.id} className="space-y-3 rounded-xl border border-line bg-white p-4">
              <p className="text-base font-semibold">
                {location.kind === "rack" ? t(lang, "ops_rack") : t(lang, "ops_bin")} {location.code}
                {parent ? ` · ${parent.code}` : ""} · {t(lang, "ops_sort_n", { n: location.sortKey })}
                {location.active ? "" : ` · ${t(lang, "ops_off")}`}
              </p>
              {canEdit ? (
                <div className="space-y-2">
                  <form action={updateLocationAction} className="space-y-2">
                    <input type="hidden" name="warehouseId" value={warehouse.id} />
                    <input type="hidden" name="locationId" value={location.id} />
                    <div className="grid grid-cols-2 gap-2">
                      <input name="code" defaultValue={location.code} aria-label={t(lang, "ops_code")} className="h-11 rounded-xl border border-line px-3 text-base font-medium uppercase" />
                      <input name="name" defaultValue={location.name} aria-label={t(lang, "ops_name")} className="h-11 rounded-xl border border-line px-3 text-base font-medium" />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="text-base font-medium">
                        <Tx k="ops_sort" />
                        <input name="sortKey" type="number" min={0} max={100000} defaultValue={location.sortKey} className="ml-2 h-11 w-28 rounded-xl border border-line px-3 text-base font-medium" />
                      </label>
                      <label className="flex min-h-11 items-center gap-2 px-2 text-base font-medium">
                        <input type="checkbox" name="active" value="1" defaultChecked={location.active} className="h-7 w-7" />
                        <Tx k="ops_active" />
                      </label>
                      <button className={tapClass("primary", "h-11")}><Tx k="ops_save" /></button>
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
                      <button className={tapClass("ghost", "h-11 w-11 text-2xl")}>−</button>
                    </form>
                    <form action={updateLocationAction}>
                      <input type="hidden" name="warehouseId" value={warehouse.id} />
                      <input type="hidden" name="locationId" value={location.id} />
                      <input type="hidden" name="code" value={location.code} />
                      <input type="hidden" name="name" value={location.name} />
                      <input type="hidden" name="sortKey" value={Math.min(100000, location.sortKey + 1)} />
                      {location.active ? <input type="hidden" name="active" value="1" /> : null}
                      <button className={tapClass("ghost", "h-11 w-11 text-2xl")}>+</button>
                    </form>
                  </div>
                </div>
              ) : (
                <p className="text-base font-medium">{location.name}</p>
              )}
            </article>
          );
        })}
      </section>

      {canEdit ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <form action={createLocationAction} className="space-y-2 rounded-xl border border-line bg-white p-4">
            <h2 className="text-xl font-semibold"><Tx k="ops_new_rack" /></h2>
            <input type="hidden" name="warehouseId" value={warehouse.id} />
            <input type="hidden" name="kind" value="rack" />
            <input name="code" placeholder={t(lang, "ops_code")} aria-label={t(lang, "ops_code")} className="h-11 w-full rounded-xl border border-line px-3 text-base font-medium uppercase" />
            <input name="name" placeholder={t(lang, "ops_name")} aria-label={t(lang, "ops_name")} className="h-11 w-full rounded-xl border border-line px-3 text-base font-medium" />
            <input name="sortKey" type="number" min={0} defaultValue={((racks.at(-1)?.sortKey || 0) + 10)} aria-label={t(lang, "ops_sort")} className="h-11 w-full rounded-xl border border-line px-3 text-base font-medium" />
            <button className={tapClass("primary", "h-11 w-full")}><Tx k="ops_add_rack" /></button>
          </form>
          <form action={createLocationAction} className="space-y-2 rounded-xl border border-line bg-white p-4">
            <h2 className="text-xl font-semibold"><Tx k="ops_new_bin" /></h2>
            <input type="hidden" name="warehouseId" value={warehouse.id} />
            <input type="hidden" name="kind" value="bin" />
            <select name="parentId" aria-label={t(lang, "ops_rack")} className="h-11 w-full rounded-xl border border-line bg-white px-3 text-base font-medium">
              {racks.map((rack) => (
                <option key={rack.id} value={rack.id}>
                  {rack.code}
                </option>
              ))}
            </select>
            <input name="code" placeholder={t(lang, "ops_code")} aria-label={t(lang, "ops_code")} className="h-11 w-full rounded-xl border border-line px-3 text-base font-medium uppercase" />
            <input name="name" placeholder={t(lang, "ops_name")} aria-label={t(lang, "ops_name")} className="h-11 w-full rounded-xl border border-line px-3 text-base font-medium" />
            <input name="sortKey" type="number" min={0} defaultValue={10} aria-label={t(lang, "ops_sort")} className="h-11 w-full rounded-xl border border-line px-3 text-base font-medium" />
            <button className={tapClass("primary", "h-11 w-full")} disabled={!racks.length}>
              <Tx k="ops_add_bin" />
            </button>
          </form>
        </div>
      ) : null}
    </PageMain>
  );
}
