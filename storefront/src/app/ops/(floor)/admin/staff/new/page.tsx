import { Tx } from "@/components/language";
import { DoublePin } from "@/components/ops/double-pin";
import { ErrorBanner, PageMain, tapClass } from "@/components/ops/ui";
import { createStaffAction } from "@/lib/ops/admin-actions";
import { listAdminWarehouses } from "@/lib/ops/admin";
import { opsErrorText } from "@/lib/ops/errors";
import { OPS_ROLES, roleLabel } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";

export const dynamic = "force-dynamic";

export default async function NewStaffPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireOps("admin");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const warehouses = listAdminWarehouses().filter((row) => row.active);
  return (
    <PageMain>
      <h1 className="text-2xl font-semibold"><Tx k="ops_new_staff" /></h1>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {!warehouses.length ? <p className="text-base"><Tx k="ops_need_wh" /></p> : null}
      {warehouses.length ? (
        <form action={createStaffAction} className="space-y-4">
          <label className="block text-base font-medium">
            <Tx k="ops_name" />
            <input name="name" required className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium" />
          </label>
          <label className="block text-base font-medium">
            <Tx k="ops_code_auto" />
            <input name="code" autoCapitalize="characters" className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium uppercase" />
          </label>
          <fieldset className="space-y-2">
            <legend className="text-base font-semibold"><Tx k="ops_role" /></legend>
            <div className="grid grid-cols-2 gap-2">
              {OPS_ROLES.map((role) => (
                <label key={role} className="flex min-h-11 items-center gap-3 rounded-xl border border-line bg-white px-4 text-base font-medium">
                  <input type="radio" name="role" value={role} required className="h-7 w-7" />
                  {roleLabel(role, lang)}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-base font-semibold"><Tx k="ops_warehouse" /></legend>
            <div className="grid gap-2">
              {warehouses.map((warehouse) => (
                <label key={warehouse.id} className="flex min-h-11 items-center gap-3 rounded-xl border border-line bg-white px-4 text-base font-medium">
                  <input type="checkbox" name="warehouseId" value={warehouse.id} className="h-7 w-7" />
                  {warehouse.code} · {warehouse.name}
                </label>
              ))}
            </div>
          </fieldset>
          <DoublePin submitKey="ops_make_staff" />
          <p className="text-base"><Tx k="ops_pin_twice" /></p>
          <noscript>
            <button className={tapClass("primary", "h-11 w-full")}><Tx k="ops_make_staff" /></button>
          </noscript>
        </form>
      ) : null}
    </PageMain>
  );
}
