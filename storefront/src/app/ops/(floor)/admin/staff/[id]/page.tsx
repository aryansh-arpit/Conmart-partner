import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { DoublePin } from "@/components/ops/double-pin";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { getAdminStaff, listAdminWarehouses } from "@/lib/ops/admin";
import { resetStaffPinAction, setStaffActiveAction, unlockStaffAction, updateStaffRoleAction, updateStaffWarehousesAction } from "@/lib/ops/admin-actions";
import { opsErrorText } from "@/lib/ops/errors";
import { OPS_ROLES, opsCan, roleLabel } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";
import { translateFlash } from "@/lib/i18n/flash";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || "" : value || "";
}

export default async function StaffDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireOps("admin.view");
  const lang = await readStaffLang("ops");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const person = getAdminStaff(Number(id));
  if (!person) notFound();
  const query = await searchParams;
  const canEdit = opsCan(session.role, "admin");
  const warehouses = listAdminWarehouses().filter((row) => row.active || person.warehouseIds.includes(row.id));
  const ok = one(query.ok);
  return (
    <PageMain>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{person.name}</h1>
          <p className="text-base">
            {person.code} · {roleLabel(person.role, lang)} · {person.active ? t(lang, "ops_active") : t(lang, "ops_off")}
            {person.locked ? ` · ${t(lang, "ops_locked")}` : ""}
            {person.failedAttempts ? ` · ${t(lang, "ops_failed_pin", { n: person.failedAttempts })}` : ""}
          </p>
        </div>
        <TapLink href="/ops/admin/staff"><Tx k="ops_list" /></TapLink>
      </div>
      <ErrorBanner message={opsErrorText(one(query.error), lang)} />
      {ok ? <p className="text-base font-medium">{translateFlash(lang, ok)}</p> : null}

      <section className="space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-xl font-semibold"><Tx k="ops_role" /></h2>
        {canEdit ? (
          <form action={updateStaffRoleAction} className="grid grid-cols-2 gap-2">
            <input type="hidden" name="staffId" value={person.id} />
            {OPS_ROLES.map((role) => (
              <button key={role} name="role" value={role} className={tapClass(role === person.role ? "primary" : "ghost", "h-11")}>
                {roleLabel(role, lang)}
              </button>
            ))}
          </form>
        ) : (
          <p className="text-base font-medium">{roleLabel(person.role, lang)}</p>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-white p-4">
        <h2 className="text-xl font-semibold"><Tx k="ops_warehouse" /></h2>
        {canEdit ? (
          <form action={updateStaffWarehousesAction} className="space-y-2">
            <input type="hidden" name="staffId" value={person.id} />
            {warehouses.map((warehouse) => (
              <label key={warehouse.id} className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-4 text-base font-medium">
                <input type="checkbox" name="warehouseId" value={warehouse.id} defaultChecked={person.warehouseIds.includes(warehouse.id)} className="h-7 w-7" />
                {warehouse.code} · {warehouse.name}
              </label>
            ))}
            <button className={tapClass("primary", "h-11 w-full")}><Tx k="ops_save_wh" /></button>
          </form>
        ) : (
          <p className="text-base font-medium">{person.warehouseCodes.join(", ") || t(lang, "ops_no_wh")}</p>
        )}
      </section>

      {canEdit ? (
        <section className="space-y-3 rounded-xl border border-line bg-white p-4">
          <h2 className="text-xl font-semibold"><Tx k="ops_reset_pin" /></h2>
          <form action={resetStaffPinAction}>
            <input type="hidden" name="staffId" value={person.id} />
            <DoublePin submitKey="ops_set_pin" />
          </form>
        </section>
      ) : null}

      {canEdit ? (
        <div className="grid grid-cols-2 gap-3">
          <form action={setStaffActiveAction}>
            <input type="hidden" name="staffId" value={person.id} />
            <input type="hidden" name="active" value={person.active ? "0" : "1"} />
            <button className={tapClass(person.active ? "danger" : "primary", "h-11 w-full")}>{person.active ? <Tx k="ops_turn_off" /> : <Tx k="ops_turn_on" />}</button>
          </form>
          <form action={unlockStaffAction}>
            <input type="hidden" name="staffId" value={person.id} />
            <button className={tapClass("ghost", "h-11 w-full")}><Tx k="ops_unlock" /></button>
          </form>
        </div>
      ) : null}
    </PageMain>
  );
}
