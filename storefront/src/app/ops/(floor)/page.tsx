import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listGrns } from "@/lib/ops/grn";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function OpsHomePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps();
  const query = await searchParams;
  const canReceive = opsCan(session.role, "receive");
  const canApprove = opsCan(session.role, "approve");
  const canAdmin = opsCan(session.role, "admin.view");
  const drafts = canReceive ? listGrns(session.warehouseId, ["draft"]).length : 0;
  const pending = canApprove ? listGrns(session.warehouseId, ["submitted"]).length : 0;
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Aaj ka kaam</h1>
      <p className="text-xl">
        {session.warehouseName}. {session.warehouseCode}.
      </p>
      <ErrorBanner message={opsErrorText(query.error)} />
      <div className="grid grid-cols-2 gap-4">
        {canReceive ? (
          <TapLink href="/ops/receive" tone="primary" className="min-h-32 flex-col gap-1 text-2xl">
            Maal receive
            <span className="text-lg font-semibold">{drafts} draft</span>
          </TapLink>
        ) : null}
        <TapLink href="/ops/lookup" tone="primary" className="min-h-32 text-2xl">
          Stock dekho
        </TapLink>
        {canApprove ? (
          <TapLink href="/ops/receive/pending" tone="ghost" className="min-h-32 flex-col text-2xl">
            GRN approve
            <span className="text-lg font-semibold">{pending} pending</span>
          </TapLink>
        ) : null}
        {canAdmin ? (
          <TapLink href="/ops/admin" tone="ghost" className="min-h-32 text-2xl">
            Staff / warehouse
          </TapLink>
        ) : null}
      </div>
    </PageMain>
  );
}
