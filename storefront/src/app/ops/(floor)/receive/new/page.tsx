import { createGrnAction } from "@/lib/ops/actions";
import { listOpenPos, listSuppliers } from "@/lib/ops/catalog";
import { ErrorBanner, PageMain } from "@/components/ops/ui";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { tapClass } from "@/components/ops/ui";

export const dynamic = "force-dynamic";

export default async function NewGrnPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("receive");
  const query = await searchParams;
  const suppliers = listSuppliers();
  const pos = listOpenPos(session.warehouseId);
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Naya GRN</h1>
      <p className="text-xl">
        Warehouse: {session.warehouseName} ({session.warehouseCode})
      </p>
      <ErrorBanner message={opsErrorText(query.error)} />
      {!suppliers.length ? <p className="text-xl">Supplier nahi hai. `npm run seed:ops` se demo data banta hai.</p> : null}
      {suppliers.length ? (
        <form action={createGrnAction} className="space-y-4">
          <fieldset className="space-y-3">
            <legend className="text-2xl font-extrabold">Supplier</legend>
            <div className="grid grid-cols-2 gap-3">
              {suppliers.map((supplier, index) => (
                <label key={supplier.id} className="flex min-h-14 items-center gap-3 rounded-2xl border-2 border-black bg-white px-4 text-xl font-bold">
                  <input type="radio" name="supplierId" value={supplier.id} defaultChecked={index === 0} className="h-7 w-7" required />
                  {supplier.name}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-xl font-bold">
            PO (optional)
            <select name="poId" className="mt-2 h-14 w-full rounded-2xl border-2 border-black bg-white px-3 text-xl font-bold">
              <option value="">Bina PO</option>
              {pos.map((po) => (
                <option key={po.id} value={po.id}>
                  {po.number} · {po.supplierName}
                </option>
              ))}
            </select>
          </label>
          <button className={tapClass("primary", "h-16 w-full text-2xl")}>GRN shuru karo</button>
        </form>
      ) : null}
    </PageMain>
  );
}
