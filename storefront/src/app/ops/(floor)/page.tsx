import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { opsCounts } from "@/lib/ops/fulfil";
import { listGrns } from "@/lib/ops/grn";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { listSlaAlerts } from "@/lib/sla/engine";
import { listReturnToWarehouse } from "@/lib/order-cancel-flow";

export const dynamic = "force-dynamic";

function Tile({ href, title, count, sub, tone = "primary" }: { href: string; title: string; count: number; sub: string; tone?: "primary" | "ghost" }) {
  return (
    <TapLink href={href} tone={tone} className="min-h-32 flex-col items-start justify-between gap-1 px-4 py-3 text-left">
      <span className="text-xl leading-tight">{title}</span>
      <span className="text-5xl font-extrabold leading-none">{count}</span>
      <span className="text-base font-semibold">{sub}</span>
    </TapLink>
  );
}

export default async function OpsHomePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps();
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
      <h1 className="text-4xl font-extrabold">Aaj ka kaam</h1>
      <p className="text-xl">
        {session.warehouseName}. {session.warehouseCode}.
        {counts.linked ? " Website stock isi warehouse ke store se aata hai." : " Store link nahi hai. GRN approve nahi hoga."}
      </p>
      <ErrorBanner message={opsErrorText(query.error)} />
      {listSlaAlerts({ warehouseId: session.warehouseId }).length ? (
        <section className="space-y-2 rounded-2xl border border-bad bg-white p-3">
          <p className="text-lg font-semibold text-bad">
            {listSlaAlerts({ warehouseId: session.warehouseId }).length} order alert{listSlaAlerts({ warehouseId: session.warehouseId }).length === 1 ? "" : "s"} stuck at this warehouse. Check pick, pack, or handover.
          </p>
          {listSlaAlerts({ warehouseId: session.warehouseId }).map((alert) => (
            <p key={alert.id} className="text-base">
              {alert.orderNumber} · {alert.rule.replaceAll("_", " ")} · {alert.stage} · stuck {alert.minutesStuck} min
            </p>
          ))}
        </section>
      ) : null}
      {listReturnToWarehouse().length ? (
        <section className="space-y-2 rounded-2xl border border-bad bg-white p-3" data-testid="ops-return-warehouse">
          <p className="text-lg font-semibold text-bad">Return to warehouse</p>
          {listReturnToWarehouse().map((row) => (
            <p key={row.id} className="text-base">{row.number} · bring goods back · {row.status}</p>
          ))}
        </section>
      ) : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {canPick ? <Tile href="/ops/orders" title="Pick karna hai" count={counts.toPick} sub={`${counts.openPickLists} pick list chal rahi`} /> : null}
        {opsCan(role, "pack") ? <Tile href="/ops/pack" title="Pack karna hai" count={counts.toPack} sub={`${counts.picking} abhi pick mein`} /> : null}
        {opsCan(role, "dispatch") ? <Tile href="/ops/dispatch" title="Dispatch karna hai" count={counts.toDispatch} sub="packed, gaadi ka wait" /> : null}
        {canTransfer ? (
          <Tile href="/ops/transfers" title="Transfer raste mein" count={counts.transfersIn + counts.transfersOut} sub={`${counts.transfersIn} aane wale · ${counts.transfersOut} jaane wale · ${counts.transferDrafts} draft`} tone="ghost" />
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {canReceive ? (
          <TapLink href="/ops/receive" tone="ghost" className="min-h-24 flex-col gap-1 text-2xl">
            Maal receive
            <span className="text-lg font-semibold">{drafts} draft</span>
          </TapLink>
        ) : null}
        <TapLink href="/ops/lookup" tone="ghost" className="min-h-24 text-2xl">
          Stock dekho
        </TapLink>
        {canApprove ? (
          <TapLink href="/ops/receive/pending" tone="ghost" className="min-h-24 flex-col text-2xl">
            GRN approve
            <span className="text-lg font-semibold">{pending} pending</span>
          </TapLink>
        ) : null}
        {canAdmin ? (
          <TapLink href="/ops/admin" tone="ghost" className="min-h-24 text-2xl">
            Staff / warehouse
          </TapLink>
        ) : null}
      </div>
    </PageMain>
  );
}
