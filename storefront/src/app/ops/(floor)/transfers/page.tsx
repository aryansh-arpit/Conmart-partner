import { Tx } from "@/components/language";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listTransfers } from "@/lib/ops/transfers";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { formatWhen } from "@/lib/money";
import { readStaffLang } from "@/lib/lang-cookie";
import { t, type MessageKey } from "@/lib/i18n";

export const dynamic = "force-dynamic";

const STATUS_KEY: Record<string, MessageKey> = {
  draft: "ops_st_draft",
  in_transit: "ops_st_transit",
  received: "ops_st_received",
  cancelled: "ops_st_cancelled",
};

export default async function TransfersPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("lookup");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const rows = listTransfers(session.warehouseId);
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold"><Tx k="ops_transfer" /></h1>
        {opsCan(session.role, "transfer") ? (
          <TapLink href="/ops/transfers/new" tone="primary">
            <Tx k="ops_new_transfer" />
          </TapLink>
        ) : null}
      </div>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {!rows.length ? <p className="text-base"><Tx k="ops_no_xfer" /></p> : null}
      <div className="grid gap-3">
        {rows.map((row) => (
          <TapLink
            key={row.id}
            href={`/ops/transfers/${row.id}`}
            tone={row.status === "in_transit" && row.direction === "in" ? "primary" : "ghost"}
            className="h-auto min-h-16 w-full justify-between px-4 py-3 text-left"
          >
            <span>
              <span className="block text-xl font-semibold">
                {row.number} · {row.direction === "out" ? "→" : "←"} {row.otherCode}
              </span>
              <span className="block text-base">
                {row.otherCity} · {STATUS_KEY[row.status] ? t(lang, STATUS_KEY[row.status]) : row.status} · {t(lang, "ops_line_n", { n: row.lineCount })} · {t(lang, "ops_qty_n", { n: row.qty })}
              </span>
              <span className="block text-base">{formatWhen(row.createdAt, lang)}</span>
            </span>
          </TapLink>
        ))}
      </div>
    </PageMain>
  );
}
