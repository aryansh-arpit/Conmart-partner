import { ErrorBanner, PageMain, tapClass } from "@/components/ops/ui";
import { listAdminPos } from "@/lib/ops/procurement";
import { listAdminSuppliers } from "@/lib/ops/procurement";
import { approvePoAction, closePoAction, createPoAction, importPosAction } from "@/lib/ops/procurement-actions";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { getSqlite } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function PurchaseOrdersPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const session = await requireOps("admin.view");
  const query = await searchParams;
  const pos = listAdminPos(session.warehouseId);
  const suppliers = listAdminSuppliers().filter((row) => row.active);
  const variants = getSqlite()
    .prepare(`SELECT v.id, CASE WHEN v.sku <> '' THEN v.sku ELSE p.sku END as sku, p.name FROM variants v JOIN products p ON p.id = v.product_id WHERE v.enabled = 1 AND p.enabled = 1 ORDER BY p.name LIMIT 200`)
    .all() as { id: number; sku: string; name: string }[];
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Purchase orders</h1>
      <ErrorBanner message={opsErrorText(query.error)} />
      {query.ok ? <p className="text-xl font-bold">Save ho gaya.</p> : null}
      {pos.map((po) => (
        <article key={po.id} className="space-y-2 rounded-2xl border-2 border-black bg-white p-4">
          <p className="text-2xl font-extrabold">
            {po.number} · {po.supplierName} · {po.status}
          </p>
          <p className="text-lg">
            {po.qtyReceived}/{po.qtyOrdered} received · {po.lineCount} lines
          </p>
          {po.status === "draft" ? (
            <form action={approvePoAction}>
              <input type="hidden" name="poId" value={po.id} />
              <button className={tapClass("primary", "h-14")}>Approve</button>
            </form>
          ) : null}
          {["draft", "open", "partial"].includes(po.status) ? (
            <form action={closePoAction}>
              <input type="hidden" name="poId" value={po.id} />
              <button className={tapClass("ghost", "h-14")}>Close</button>
            </form>
          ) : null}
        </article>
      ))}
      <form action={createPoAction} className="space-y-2 rounded-2xl border-2 border-black bg-white p-4">
        <h2 className="text-2xl font-extrabold">Naya PO</h2>
        <select name="supplierId" className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold">
          {suppliers.map((supplier) => (
            <option key={supplier.id} value={supplier.id}>
              {supplier.name}
            </option>
          ))}
        </select>
        <select name="variantId" className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold">
          {variants.map((variant) => (
            <option key={variant.id} value={variant.id}>
              {variant.sku} · {variant.name}
            </option>
          ))}
        </select>
        <input name="qtyOrdered" type="number" min={1} defaultValue={1} className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold" />
        <input name="note" placeholder="Note" className="h-14 w-full rounded-2xl border-2 border-black px-3 text-xl font-bold" />
        <button className={tapClass("primary", "h-14 w-full")}>Create draft PO</button>
      </form>
      <form action={importPosAction} className="space-y-2">
        <h2 className="text-2xl font-extrabold">CSV import</h2>
        <p className="text-lg">supplier,sku,qty</p>
        <textarea name="csv" rows={5} className="w-full rounded-2xl border-2 border-black p-3 text-lg" />
        <button className={tapClass("primary", "h-14")}>Import</button>
      </form>
    </PageMain>
  );
}
