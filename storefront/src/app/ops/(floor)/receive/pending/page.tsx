import { Tx } from "@/components/language";
import { formatWhen } from "@/lib/money";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listGrns } from "@/lib/ops/grn";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function PendingGrnPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("approve");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const rows = listGrns(session.warehouseId, ["submitted"]);
  return (
    <PageMain>
      <h1 className="text-2xl font-semibold"><Tx k="ops_pending_grn" /></h1>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {!rows.length ? <p className="text-base"><Tx k="ops_nothing_approve" /></p> : null}
      <div className="grid gap-3">
        {rows.map((row) => (
          <TapLink key={row.id} href={`/ops/receive/${row.id}`} tone="primary" className="h-auto min-h-16 w-full justify-between px-4 py-3 text-left">
            <span>
              <span className="block text-xl font-semibold">{row.number}</span>
              <span className="block text-base">
                {row.supplierName} · {t(lang, "ops_good_n", { n: row.qty })} · {row.createdByName}
              </span>
              <span className="block text-base">{formatWhen(row.createdAt, lang)}</span>
            </span>
          </TapLink>
        ))}
      </div>
    </PageMain>
  );
}
