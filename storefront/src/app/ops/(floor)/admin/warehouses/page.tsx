import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listAdminWarehouses } from "@/lib/ops/admin";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function WarehouseListPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("admin.view");
  const query = await searchParams;
  const rows = listAdminWarehouses();
  const canEdit = opsCan(session.role, "admin");
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-extrabold">Warehouses</h1>
        {canEdit ? (
          <TapLink href="/ops/admin/warehouses/new" tone="primary">
            Naya warehouse
          </TapLink>
        ) : null}
      </div>
      <ErrorBanner message={opsErrorText(query.error)} />
      {!rows.length ? <p className="text-xl">Abhi koi warehouse nahi.</p> : null}
      <div className="grid gap-3">
        {rows.map((row) => (
          <TapLink key={row.id} href={`/ops/admin/warehouses/${row.id}`} className="h-auto min-h-16 w-full justify-start px-4 py-3 text-left">
            <span>
              <span className="block text-2xl">
                {row.code} · {row.name}
              </span>
              <span className="block text-lg font-semibold">
                {row.cityName} · {row.active ? "active" : "band"}
              </span>
            </span>
          </TapLink>
        ))}
      </div>
    </PageMain>
  );
}
