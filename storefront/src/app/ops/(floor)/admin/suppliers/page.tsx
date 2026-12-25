import { ErrorBanner, PageMain, tapClass } from "@/components/ops/ui";
import { listAdminSuppliers } from "@/lib/ops/procurement";
import { importSuppliersAction, saveSupplierAction } from "@/lib/ops/procurement-actions";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const session = await requireOps("admin.view");
  const query = await searchParams;
  const canEdit = opsCan(session.role, "admin") || opsCan(session.role, "approve");
  const suppliers = listAdminSuppliers();
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Suppliers</h1>
      <ErrorBanner message={opsErrorText(query.error)} />
      {query.ok ? <p className="text-xl font-bold">Save ho gaya.</p> : null}
      {suppliers.map((supplier) => (
        <form key={supplier.id} action={saveSupplierAction} className="space-y-2 rounded-2xl border-2 border-black bg-white p-4">
          <input type="hidden" name="id" value={supplier.id} />
          <input name="name" defaultValue={supplier.name} className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold" />
          <input type="hidden" name="phone" value="" />
          <input type="hidden" name="gstin" value={supplier.gstin} />
          <label className="flex items-center gap-2 text-xl font-bold">
            <input type="checkbox" name="active" value="1" defaultChecked={supplier.active} className="h-7 w-7" /> Active
          </label>
          {canEdit ? <button className={tapClass("primary", "h-14")}>Save</button> : null}
        </form>
      ))}
      {canEdit ? (
        <>
          <form action={saveSupplierAction} className="space-y-2 rounded-2xl border-2 border-black bg-white p-4">
            <h2 className="text-2xl font-extrabold">Naya supplier</h2>
            <input name="name" required placeholder="Name" className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold" />
            <input type="hidden" name="phone" value="" />
            <input name="gstin" placeholder="GSTIN" className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold" />
            <input type="hidden" name="active" value="1" />
            <button className={tapClass("primary", "h-14 w-full")}>Add</button>
          </form>
          <form action={importSuppliersAction} className="space-y-2">
            <h2 className="text-2xl font-extrabold">CSV import</h2>
            <p className="text-lg">name,gstin</p>
            <textarea name="csv" rows={5} className="w-full rounded-2xl border-2 border-black p-3 text-lg" />
            <button className={tapClass("primary", "h-14")}>Import</button>
          </form>
        </>
      ) : null}
    </PageMain>
  );
}
