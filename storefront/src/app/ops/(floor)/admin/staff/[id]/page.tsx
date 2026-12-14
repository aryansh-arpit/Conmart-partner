import { notFound } from "next/navigation";
import { DoublePin } from "@/components/ops/double-pin";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { getAdminStaff, listAdminWarehouses } from "@/lib/ops/admin";
import { resetStaffPinAction, setStaffActiveAction, unlockStaffAction, updateStaffRoleAction, updateStaffWarehousesAction } from "@/lib/ops/admin-actions";
import { opsErrorText } from "@/lib/ops/errors";
import { OPS_ROLES, opsCan, roleLabel } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";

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
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const person = getAdminStaff(Number(id));
  if (!person) notFound();
  const query = await searchParams;
  const canEdit = opsCan(session.role, "admin");
  const warehouses = listAdminWarehouses().filter((row) => row.active || person.warehouseIds.includes(row.id));
  return (
    <PageMain>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl font-extrabold">{person.name}</h1>
          <p className="text-xl">
            {person.code} · {roleLabel(person.role)} · {person.active ? "active" : "band"}
            {person.locked ? " · lock" : ""}
            {person.failedAttempts ? ` · ${person.failedAttempts} galat PIN` : ""}
          </p>
        </div>
        <TapLink href="/ops/admin/staff">List</TapLink>
      </div>
      <ErrorBanner message={opsErrorText(one(query.error))} />
      {one(query.ok) ? <p className="text-xl font-bold">Save ho gaya.</p> : null}

      <section className="space-y-3 rounded-2xl border-2 border-black bg-white p-4">
        <h2 className="text-2xl font-extrabold">Role</h2>
        {canEdit ? (
          <form action={updateStaffRoleAction} className="grid grid-cols-2 gap-2">
            <input type="hidden" name="staffId" value={person.id} />
            {OPS_ROLES.map((role) => (
              <button key={role} name="role" value={role} className={tapClass(role === person.role ? "primary" : "ghost", "h-14")}>
                {roleLabel(role)}
              </button>
            ))}
          </form>
        ) : (
          <p className="text-xl font-bold">{roleLabel(person.role)}</p>
        )}
      </section>

      <section className="space-y-3 rounded-2xl border-2 border-black bg-white p-4">
        <h2 className="text-2xl font-extrabold">Warehouse</h2>
        {canEdit ? (
          <form action={updateStaffWarehousesAction} className="space-y-2">
            <input type="hidden" name="staffId" value={person.id} />
            {warehouses.map((warehouse) => (
              <label key={warehouse.id} className="flex min-h-14 items-center gap-3 rounded-2xl border-2 border-black px-4 text-xl font-bold">
                <input type="checkbox" name="warehouseId" value={warehouse.id} defaultChecked={person.warehouseIds.includes(warehouse.id)} className="h-7 w-7" />
                {warehouse.code} · {warehouse.name}
              </label>
            ))}
            <button className={tapClass("primary", "h-14 w-full")}>Warehouse save</button>
          </form>
        ) : (
          <p className="text-xl font-bold">{person.warehouseCodes.join(", ") || "Koi warehouse nahi"}</p>
        )}
      </section>

      {canEdit ? (
        <section className="space-y-3 rounded-2xl border-2 border-black bg-white p-4">
          <h2 className="text-2xl font-extrabold">PIN reset</h2>
          <form action={resetStaffPinAction}>
            <input type="hidden" name="staffId" value={person.id} />
            <DoublePin submitLabel="PIN set karo" />
          </form>
        </section>
      ) : null}

      {canEdit ? (
        <div className="grid grid-cols-2 gap-3">
          <form action={setStaffActiveAction}>
            <input type="hidden" name="staffId" value={person.id} />
            <input type="hidden" name="active" value={person.active ? "0" : "1"} />
            <button className={tapClass(person.active ? "danger" : "primary", "h-14 w-full")}>{person.active ? "Band karo" : "Wapas chalu"}</button>
          </form>
          <form action={unlockStaffAction}>
            <input type="hidden" name="staffId" value={person.id} />
            <button className={tapClass("ghost", "h-14 w-full")}>Unlock</button>
          </form>
        </div>
      ) : null}
    </PageMain>
  );
}
