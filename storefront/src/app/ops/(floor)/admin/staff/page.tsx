import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listAdminStaff } from "@/lib/ops/admin";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan, roleLabel } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function StaffListPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("admin.view");
  const query = await searchParams;
  const people = listAdminStaff();
  const canEdit = opsCan(session.role, "admin");
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl font-extrabold">Staff</h1>
        {canEdit ? (
          <TapLink href="/ops/admin/staff/new" tone="primary">
            Naya staff
          </TapLink>
        ) : null}
      </div>
      <ErrorBanner message={opsErrorText(query.error)} />
      {!people.length ? <p className="text-xl">Abhi koi staff nahi.</p> : null}
      <div className="grid gap-3">
        {people.map((person) => (
          <TapLink key={person.id} href={`/ops/admin/staff/${person.id}`} className="h-auto min-h-16 w-full justify-start px-4 py-3 text-left">
            <span>
              <span className="block text-2xl">
                {person.name} · {person.code}
              </span>
              <span className="block text-lg font-semibold">
                {roleLabel(person.role)} · {person.active ? "active" : "band"}
                {person.locked ? " · lock" : ""} · {person.warehouseCodes.join(", ") || "koi warehouse nahi"}
              </span>
            </span>
          </TapLink>
        ))}
      </div>
    </PageMain>
  );
}
