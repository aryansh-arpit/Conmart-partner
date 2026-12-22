import { Tx } from "@/components/language";
import { formatWhen } from "@/lib/money";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listGrns } from "@/lib/ops/grn";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";
import { displayGrnStatus } from "@/lib/i18n/status";

export const dynamic = "force-dynamic";

export default async function ReceiveListPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("receive");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const rows = listGrns(session.warehouseId, ["draft", "submitted", "approved", "rejected"]);
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold"><Tx k="ops_receive_goods" /></h1>
        <TapLink href="/ops/receive/new" tone="primary">
          <Tx k="ops_new_grn" />
        </TapLink>
      </div>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {!rows.length ? <p className="text-base"><Tx k="ops_no_grn" /></p> : null}
      <div className="grid gap-3">
        {rows.map((row) => (
          <TapLink key={row.id} href={`/ops/receive/${row.id}`} className="h-auto min-h-16 w-full justify-between px-4 py-3 text-left">
            <span>
              <span className="block text-xl font-semibold">{row.number}</span>
              <span className="block text-base">
                {row.supplierName} · {displayGrnStatus(lang, row.status)} · {t(lang, "ops_line_n", { n: row.lineCount })} · {t(lang, "ops_good_n", { n: row.qty })}
              </span>
              <span className="block text-base">{row.createdByName} · {formatWhen(row.createdAt, lang)}</span>
            </span>
          </TapLink>
        ))}
      </div>
    </PageMain>
  );
}
