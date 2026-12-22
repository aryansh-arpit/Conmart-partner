import { Tx } from "@/components/language";
import { TestTag } from "@/components/test-tag";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listFulfilments } from "@/lib/ops/fulfil";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { formatInr, formatWhen } from "@/lib/money";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function PackListPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("pack");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const ready = listFulfilments(session.warehouseId, "picked");
  const picking = listFulfilments(session.warehouseId, "picking");
  const packed = listFulfilments(session.warehouseId, "packed");
  return (
    <PageMain>
      <h1 className="text-2xl font-semibold"><Tx k="ops_pack" /></h1>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {!ready.length ? <p className="text-base"><Tx k="ops_no_pack" /></p> : null}
      <div className="grid gap-3">
        {ready.map((row) => (
          <TapLink key={row.id} href={`/ops/pack/${row.id}`} tone="primary" className="h-auto min-h-20 w-full justify-between px-4 py-3 text-left">
            <span>
              <span className="block text-2xl font-semibold">{row.orderNumber}<TestTag on={row.isTest} /></span>
              <span className="block text-base">
                {row.name} · {row.area || row.pincode} · {t(lang, "ops_qty_n", { n: row.picked })}{row.shorts ? ` · ${t(lang, "ops_short_n", { n: row.shorts })}` : ""}
              </span>
              <span className="block text-base">
                {row.paymentMethod.toUpperCase()} {formatInr(row.totalPaise)} · {formatWhen(row.updatedAt, lang)}
              </span>
            </span>
          </TapLink>
        ))}
      </div>
      {picking.length ? (
        <section className="space-y-2">
          <h2 className="text-xl font-semibold"><Tx k="ops_still_picking" /></h2>
          {picking.map((row) => (
            <p key={row.id} className="rounded-xl border border-dashed border-line bg-white px-4 py-3 text-base">
              {row.orderNumber}{row.isTest ? " · TEST" : ""} · {row.name}
            </p>
          ))}
        </section>
      ) : null}
      {packed.length ? (
        <section className="space-y-2">
          <h2 className="text-xl font-semibold"><Tx k="ops_packed_wait" /></h2>
          {packed.map((row) => (
            <TapLink key={row.id} href={`/ops/pack/${row.id}`} className="h-auto min-h-11 w-full justify-start px-4 text-left text-base">
              {row.orderNumber}{row.isTest ? " · TEST" : ""} · {row.name}
            </TapLink>
          ))}
        </section>
      ) : null}
    </PageMain>
  );
}
