import { Tx } from "@/components/language";
import { createGrnAction } from "@/lib/ops/actions";
import { listOpenPos, listSuppliers } from "@/lib/ops/catalog";
import { ErrorBanner, PageMain } from "@/components/ops/ui";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { tapClass } from "@/components/ops/ui";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function NewGrnPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("receive");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const suppliers = listSuppliers();
  const pos = listOpenPos(session.warehouseId);
  return (
    <PageMain>
      <h1 className="text-2xl font-semibold"><Tx k="ops_new_grn" /></h1>
      <p className="text-base">
        {t(lang, "ops_wh_line", { name: session.warehouseName, code: session.warehouseCode })}
      </p>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {!suppliers.length ? <p className="text-base"><Tx k="ops_no_supplier" /></p> : null}
      {suppliers.length ? (
        <form action={createGrnAction} className="space-y-4">
          <fieldset className="space-y-3">
            <legend className="text-xl font-semibold"><Tx k="ops_supplier" /></legend>
            <div className="grid grid-cols-2 gap-3">
              {suppliers.map((supplier, index) => (
                <label key={supplier.id} className="flex min-h-11 items-center gap-3 rounded-xl border border-line bg-white px-4 text-base font-medium">
                  <input type="radio" name="supplierId" value={supplier.id} defaultChecked={index === 0} className="h-7 w-7" required />
                  {supplier.name}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-base font-medium">
            <Tx k="ops_po_optional" />
            <select name="poId" className="mt-2 h-11 w-full rounded-xl border border-line bg-white px-3 text-base font-medium">
              <option value="">{t(lang, "ops_no_po")}</option>
              {pos.map((po) => (
                <option key={po.id} value={po.id}>
                  {po.number} · {po.supplierName}
                </option>
              ))}
            </select>
          </label>
          <button className={tapClass("primary", "h-11 w-full text-base")}><Tx k="ops_start_grn" /></button>
        </form>
      ) : null}
    </PageMain>
  );
}
