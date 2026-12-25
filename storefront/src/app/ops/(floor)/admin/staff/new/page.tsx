import { DoublePin } from "@/components/ops/double-pin";
import { ErrorBanner, PageMain, tapClass } from "@/components/ops/ui";
import { createStaffAction } from "@/lib/ops/admin-actions";
import { listAdminWarehouses } from "@/lib/ops/admin";
import { opsErrorText } from "@/lib/ops/errors";
import { OPS_ROLES, roleLabel } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function NewStaffPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireOps("admin");
  const query = await searchParams;
  const warehouses = listAdminWarehouses().filter((row) => row.active);
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Naya staff</h1>
      <ErrorBanner message={opsErrorText(query.error)} />
      {!warehouses.length ? <p className="text-xl">Pehle ek warehouse banao.</p> : null}
      {warehouses.length ? (
        <form action={createStaffAction} className="space-y-4">
          <label className="block text-xl font-bold">
            Naam
            <input name="name" required className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-2xl font-bold" />
          </label>
          <label className="block text-xl font-bold">
            Code (khali = auto)
            <input name="code" autoCapitalize="characters" className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-2xl font-bold uppercase" />
          </label>
          <fieldset className="space-y-2">
            <legend className="text-xl font-extrabold">Role</legend>
            <div className="grid grid-cols-2 gap-2">
              {OPS_ROLES.map((role) => (
                <label key={role} className="flex min-h-14 items-center gap-3 rounded-2xl border-2 border-black bg-white px-4 text-xl font-bold">
                  <input type="radio" name="role" value={role} required className="h-7 w-7" />
                  {roleLabel(role)}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-xl font-extrabold">Warehouse</legend>
            <div className="grid gap-2">
              {warehouses.map((warehouse) => (
                <label key={warehouse.id} className="flex min-h-14 items-center gap-3 rounded-2xl border-2 border-black bg-white px-4 text-xl font-bold">
                  <input type="checkbox" name="warehouseId" value={warehouse.id} className="h-7 w-7" />
                  {warehouse.code} · {warehouse.name}
                </label>
              ))}
            </div>
          </fieldset>
          <DoublePin submitLabel="Staff banao" />
          <p className="text-lg">PIN do baar daalo. Save tabhi hoga.</p>
          <noscript>
            <button className={tapClass("primary", "h-14 w-full")}>Staff banao</button>
          </noscript>
        </form>
      ) : null}
    </PageMain>
  );
}
