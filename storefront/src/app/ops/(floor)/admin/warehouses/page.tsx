import { Tx } from "@/components/language";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listAdminWarehouses } from "@/lib/ops/admin";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function WarehouseListPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("admin.view");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const rows = listAdminWarehouses();
  const canEdit = opsCan(session.role, "admin");
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold"><Tx k="ops_warehouses" /></h1>
        {canEdit ? (
          <TapLink href="/ops/admin/warehouses/new" tone="primary">
            <Tx k="ops_new_wh" />
          </TapLink>
        ) : null}
      </div>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {!rows.length ? <p className="text-base"><Tx k="ops_no_wh_yet" /></p> : null}
      <div className="grid gap-3">
        {rows.map((row) => (
          <TapLink key={row.id} href={`/ops/admin/warehouses/${row.id}`} className="h-auto min-h-16 w-full justify-start px-4 py-3 text-left">
            <span>
              <span className="block text-xl font-semibold">
                {row.code} · {row.name}
              </span>
              <span className="block text-base">
                {row.cityName} · {row.active ? t(lang, "ops_active") : t(lang, "ops_off")}
              </span>
            </span>
          </TapLink>
        ))}
      </div>
    </PageMain>
  );
}
