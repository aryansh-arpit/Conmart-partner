import { Tx } from "@/components/language";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { opsCounts } from "@/lib/ops/fulfil";
import { listGrns } from "@/lib/ops/grn";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

function Tile({ href, title, count, sub, tone = "primary" }: { href: string; title: React.ReactNode; count: number; sub: React.ReactNode; tone?: "primary" | "ghost" }) {
  return (
    <TapLink href={href} tone={tone} className="min-h-32 flex-col items-start justify-between gap-1 px-4 py-3 text-left">
      <span className="text-base leading-tight">{title}</span>
      <span className="text-4xl font-semibold leading-none">{count}</span>
      <span className="text-base">{sub}</span>
    </TapLink>
  );
}

export default async function OpsHomePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps();
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const role = session.role;
  const canReceive = opsCan(role, "receive");
  const canApprove = opsCan(role, "approve");
  const canAdmin = opsCan(role, "admin.view");
  const drafts = canReceive ? listGrns(session.warehouseId, ["draft"]).length : 0;
  const pending = canApprove ? listGrns(session.warehouseId, ["submitted"]).length : 0;
  const counts = opsCounts(session.warehouseId);
  const canPick = opsCan(role, "pick") || opsCan(role, "picklist");
  const canTransfer = opsCan(role, "transfer") || opsCan(role, "transfer.receive");
  return (
    <PageMain>
      <h1 className="text-2xl font-semibold"><Tx k="ops_today" /></h1>
      <p className="text-base">
        {session.warehouseName}. {session.warehouseCode}.
        {counts.linked ? <> <Tx k="ops_stock_linked" /></> : <> <Tx k="ops_stock_unlinked" /></>}
      </p>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {canPick ? <Tile href="/ops/orders" title={<Tx k="ops_to_pick" />} count={counts.toPick} sub={<Tx k="ops_pick_running" vars={{ n: counts.openPickLists }} />} /> : null}
        {opsCan(role, "pack") ? <Tile href="/ops/pack" title={<Tx k="ops_to_pack" />} count={counts.toPack} sub={<Tx k="ops_picking_now" vars={{ n: counts.picking }} />} /> : null}
        {opsCan(role, "dispatch") ? <Tile href="/ops/dispatch" title={<Tx k="ops_to_dispatch" />} count={counts.toDispatch} sub={<Tx k="ops_wait_vehicle" />} /> : null}
        {canTransfer ? (
          <Tile href="/ops/transfers" title={<Tx k="ops_transfer_road" />} count={counts.transfersIn + counts.transfersOut} sub={<Tx k="ops_transfer_sub" vars={{ in: counts.transfersIn, out: counts.transfersOut, draft: counts.transferDrafts }} />} tone="ghost" />
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {canReceive ? (
          <TapLink href="/ops/receive" tone="ghost" className="min-h-24 flex-col gap-1 text-base">
            <Tx k="ops_receive_goods" />
            <span className="text-base"><Tx k="ops_draft_n" vars={{ n: drafts }} /></span>
          </TapLink>
        ) : null}
        <TapLink href="/ops/lookup" tone="ghost" className="min-h-24 text-base">
          <Tx k="ops_stock_look" />
        </TapLink>
        {canApprove ? (
          <TapLink href="/ops/receive/pending" tone="ghost" className="min-h-24 flex-col text-base">
            <Tx k="ops_grn_approve" />
            <span className="text-base"><Tx k="ops_pending_n" vars={{ n: pending }} /></span>
          </TapLink>
        ) : null}
        {canAdmin ? (
          <TapLink href="/ops/admin" tone="ghost" className="min-h-24 text-base">
            <Tx k="ops_staff_wh" />
          </TapLink>
        ) : null}
      </div>
    </PageMain>
  );
}
