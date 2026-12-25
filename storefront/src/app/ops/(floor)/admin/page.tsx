import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function OpsAdminPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("admin.view");
  const query = await searchParams;
  const canEdit = opsCan(session.role, "admin");
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Admin</h1>
      <p className="text-xl">{canEdit ? "Staff aur warehouse." : "Sirf dekh sakte ho. Change manager karega."}</p>
      <ErrorBanner message={opsErrorText(query.error)} />
      <div className="grid grid-cols-2 gap-4">
        <TapLink href="/ops/admin/staff" tone="primary" className="min-h-32 text-2xl">
          Staff
        </TapLink>
        <TapLink href="/ops/admin/warehouses" tone="primary" className="min-h-32 text-2xl">
          Warehouse
        </TapLink>
        <TapLink href="/ops/admin/suppliers" tone="primary" className="min-h-32 text-2xl">
          Suppliers
        </TapLink>
        <TapLink href="/ops/admin/purchase-orders" tone="primary" className="min-h-32 text-2xl">
          Purchase orders
        </TapLink>
      </div>
    </PageMain>
  );
}
