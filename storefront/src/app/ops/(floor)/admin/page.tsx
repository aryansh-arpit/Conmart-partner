import { Tx } from "@/components/language";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";

export const dynamic = "force-dynamic";

export default async function OpsAdminPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("admin.view");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const canEdit = opsCan(session.role, "admin");
  return (
    <PageMain>
      <h1 className="text-2xl font-semibold"><Tx k="ops_admin" /></h1>
      <p className="text-base">{canEdit ? <Tx k="ops_staff_wh_title" /> : <Tx k="ops_view_only" />}</p>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      <div className="grid grid-cols-2 gap-3">
        <TapLink href="/ops/admin/staff" tone="primary" className="min-h-32 text-base">
          <Tx k="ops_staff" />
        </TapLink>
        <TapLink href="/ops/admin/warehouses" tone="primary" className="min-h-32 text-base">
          <Tx k="ops_warehouse" />
        </TapLink>
      </div>
    </PageMain>
  );
}
