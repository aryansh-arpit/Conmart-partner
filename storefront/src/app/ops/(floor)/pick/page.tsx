import { Tx } from "@/components/language";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listPickLists, opsCounts } from "@/lib/ops/fulfil";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { formatWhen } from "@/lib/money";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function PickListsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("lookup");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const open = listPickLists(session.warehouseId, ["open"]);
  const done = listPickLists(session.warehouseId, ["done"]).slice(0, 10);
  const counts = opsCounts(session.warehouseId);
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold"><Tx k="ops_pick" /></h1>
        <TapLink href="/ops/orders" tone="primary">
          {t(lang, "ops_new_orders", { n: counts.toPick })}
        </TapLink>
      </div>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {!open.length ? <p className="text-base"><Tx k="ops_no_pick" /></p> : null}
      <div className="grid gap-3">
        {open.map((row) => (
          <TapLink key={row.id} href={`/ops/pick/${row.id}`} className="h-auto min-h-20 w-full justify-between px-4 py-3 text-left">
            <span>
              <span className="block text-xl font-semibold">{row.number}</span>
              <span className="block text-base">
                {t(lang, "ops_orders_n", { n: row.orderCount })} · {t(lang, "ops_line_done", { done: row.total - row.open, total: row.total })}{row.assignedName ? ` · ${row.assignedName}` : ""}
              </span>
              <span className="block text-base">{formatWhen(row.createdAt, lang)}</span>
            </span>
            <span className="text-3xl font-semibold">{row.open}</span>
          </TapLink>
        ))}
      </div>
      {done.length ? (
        <section className="space-y-2">
          <h2 className="text-xl font-semibold"><Tx k="ops_done" /></h2>
          {done.map((row) => (
            <TapLink key={row.id} href={`/ops/pick/${row.id}`} className="h-auto min-h-14 w-full justify-start px-4 text-left text-base">
              {row.number} · {t(lang, "ops_orders_n", { n: row.orderCount })} · {formatWhen(row.createdAt, lang)}
            </TapLink>
          ))}
        </section>
      ) : null}
    </PageMain>
  );
}
