import { Tx } from "@/components/language";
import { switchOpsWarehouseAction } from "@/lib/ops/actions";
import { warehousesForStaff } from "@/lib/ops/catalog";
import { ErrorBanner, PageMain } from "@/components/ops/ui";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { tapClass } from "@/components/ops/ui";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function SwitchWarehousePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps();
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const warehouses = warehousesForStaff(session.warehouseIds);
  return (
    <PageMain>
      <h1 className="text-2xl font-semibold"><Tx k="ops_warehouse" /></h1>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {warehouses.length < 2 ? <p className="text-base"><Tx k="ops_one_wh" /></p> : null}
      {warehouses.map((warehouse) => (
        <form key={warehouse.id} action={switchOpsWarehouseAction}>
          <input type="hidden" name="warehouseId" value={warehouse.id} />
          <button className={tapClass(warehouse.id === session.warehouseId ? "primary" : "ghost", "h-11 w-full text-base")}>
            {warehouse.name} · {warehouse.code}
            {warehouse.id === session.warehouseId ? ` · ${t(lang, "ops_now")}` : ""}
          </button>
        </form>
      ))}
    </PageMain>
  );
}
