import { Tx } from "@/components/language";
import { ErrorBanner, PageMain, TapLink } from "@/components/ops/ui";
import { listAdminStaff } from "@/lib/ops/admin";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan, roleLabel } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function StaffListPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await requireOps("admin.view");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  const people = listAdminStaff();
  const canEdit = opsCan(session.role, "admin");
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold"><Tx k="ops_staff" /></h1>
        {canEdit ? (
          <TapLink href="/ops/admin/staff/new" tone="primary">
            <Tx k="ops_new_staff" />
          </TapLink>
        ) : null}
      </div>
      <ErrorBanner message={opsErrorText(query.error, lang)} />
      {!people.length ? <p className="text-base"><Tx k="ops_no_people" /></p> : null}
      <div className="grid gap-3">
        {people.map((person) => (
          <TapLink key={person.id} href={`/ops/admin/staff/${person.id}`} className="h-auto min-h-16 w-full justify-start px-4 py-3 text-left">
            <span>
              <span className="block text-xl font-semibold">
                {person.name} · {person.code}
              </span>
              <span className="block text-base">
                {roleLabel(person.role, lang)} · {person.active ? t(lang, "ops_active") : t(lang, "ops_off")}
                {person.locked ? ` · ${t(lang, "ops_locked")}` : ""} · {person.warehouseCodes.join(", ") || t(lang, "ops_no_wh")}
              </span>
            </span>
          </TapLink>
        ))}
      </div>
    </PageMain>
  );
}
