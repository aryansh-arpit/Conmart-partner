import { switchOpsWarehouseAction } from "@/lib/ops/actions";
import { warehousesForStaff } from "@/lib/ops/catalog";
import { ErrorBanner, PageMain } from "@/components/ops/ui";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { tapClass } from "@/components/ops/ui";

export const dynamic = "force-dynamic";

export default async function SwitchWarehousePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps();
  const query = await searchParams;
  const warehouses = warehousesForStaff(session.warehouseIds);
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Warehouse</h1>
      <ErrorBanner message={opsErrorText(query.error)} />
      {warehouses.length < 2 ? <p className="text-xl">Sirf ek warehouse assign hai.</p> : null}
      {warehouses.map((warehouse) => (
        <form key={warehouse.id} action={switchOpsWarehouseAction}>
          <input type="hidden" name="warehouseId" value={warehouse.id} />
          <button className={tapClass(warehouse.id === session.warehouseId ? "primary" : "ghost", "h-16 w-full text-2xl")}>
            {warehouse.name} · {warehouse.code}
            {warehouse.id === session.warehouseId ? " · abhi" : ""}
          </button>
        </form>
      ))}
    </PageMain>
  );
}
