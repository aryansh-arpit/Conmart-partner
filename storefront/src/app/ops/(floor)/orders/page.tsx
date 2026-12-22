import { Tx } from "@/components/language";
import { TestTag } from "@/components/test-tag";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { SelectAll } from "@/components/ops/select-all";
import { createPickListAction } from "@/lib/ops/floor-actions";
import { listOrdersToPick } from "@/lib/ops/fulfil";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { warehouseLink } from "@/lib/ops/reservations";
import { formatInr, formatWhen } from "@/lib/money";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";
import { displayStatus } from "@/lib/i18n/status";

export const dynamic = "force-dynamic";

export default async function OrderQueuePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("lookup");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const canCreate = opsCan(session.role, "picklist");
  const link = warehouseLink(session.warehouseId);
  const rows = listOrdersToPick(session.warehouseId);
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold"><Tx k="ops_new_orders_h" /></h1>
        <TapLink href="/ops/pick"><Tx k="ops_pick_lists" /></TapLink>
      </div>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {!link ? <ErrorBanner message={opsErrorText("no_store", lang)} /> : null}
      {link && !rows.length ? <p className="text-base"><Tx k="ops_no_new" /></p> : null}
      {rows.length ? (
        <form action={createPickListAction} className="space-y-3">
          <div className="grid gap-2">
            {rows.map((row) => (
              <label
                key={row.id}
                className={`flex min-h-16 items-center gap-4 rounded-xl border bg-white px-4 py-3 ${row.payable ? "border-line" : "border-dashed border-bad"}`}
              >
                <input type="checkbox" name="orderId" value={row.id} disabled={!row.payable || !canCreate} className="h-8 w-8 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xl font-semibold">
                    {row.number}<TestTag on={row.isTest} /> <span className="text-base">· {t(lang, "ops_item_qty", { items: row.itemCount, qty: row.qty })}</span>
                  </span>
                  <span className="block text-base">
                    {row.name} · {row.area || row.pincode} · {row.paymentMethod.toUpperCase()} {formatInr(row.totalPaise)}
                  </span>
                  <span className="block text-base">
                    {formatWhen(row.createdAt, lang)} · {displayStatus(lang, row.status)}
                    {row.payable ? "" : ` · ${t(lang, "ops_pay_pending")}`}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {canCreate ? (
            <div className="flex flex-wrap gap-2">
              <SelectAll name="orderId" />
              <button className={tapClass("primary", "h-11 flex-1 text-base")}><Tx k="ops_make_pick" /></button>
            </div>
          ) : null}
        </form>
      ) : null}
    </PageMain>
  );
}
