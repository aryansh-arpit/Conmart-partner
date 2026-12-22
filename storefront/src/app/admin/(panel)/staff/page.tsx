import { Tx } from "@/components/language";
import { adminFlash } from "@/components/admin-ui";
import { saveStaff } from "@/lib/actions/admin";
import { saveAccess } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { t, type MessageKey } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { ROLES, STAFF_AREAS } from "@/lib/permissions";

const ROLE_KEYS: Record<string, MessageKey> = {
  owner: "admin_role_owner",
  store_manager: "admin_role_manager",
  support: "admin_role_support",
  rider: "admin_role_rider",
};

const AREA_KEYS: Record<string, MessageKey> = {
  dashboard: "admin_area_dashboard",
  orders: "admin_area_orders",
  dispatch: "admin_area_dispatch",
  auto_dispatch: "admin_area_auto",
  catalog: "admin_area_catalog",
  categories: "admin_area_categories",
  customers: "admin_area_customers",
  riders: "admin_area_riders",
  marketing: "admin_area_marketing",
  kaarigar: "admin_area_kaarigar",
  reports: "admin_area_reports",
  settings: "admin_area_settings",
  staff: "admin_area_staff",
};

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("staff.manage");
  const { ok } = await searchParams;
  const lang = await readStaffLang("admin");
  const people = getSqlite().prepare("SELECT id, name, email, role, active, store_id as storeId FROM staff ORDER BY name").all() as { id: number; name: string; email: string; role: string; active: number; storeId: number | null }[];
  const grantsFor = (staffId: number) => new Set((getSqlite().prepare("SELECT perm FROM staff_permissions WHERE staff_id = ?").all(staffId) as { perm: string }[]).map((row) => row.perm));
  const roleGrants = (role: string) => new Set((getSqlite().prepare("SELECT perm FROM role_permissions WHERE role = ?").all(role) as { perm: string }[]).map((row) => row.perm));
  const stores = getSqlite().prepare("SELECT id, name FROM stores").all() as { id: number; name: string }[];
  const roleLabel = (role: string) => (ROLE_KEYS[role] ? t(lang, ROLE_KEYS[role]) : role.replaceAll("_", " "));
  const areaLabel = (area: string) => (AREA_KEYS[area] ? t(lang, AREA_KEYS[area]) : area.replaceAll("_", " "));
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_staff_roles" /></h1>
      <p className="text-sm text-steel"><Tx k="admin_staff_help" /></p>
      {ok ? <p className="text-sm">{adminFlash(lang, ok)}</p> : null}
      {people.map((person) => (
        <form key={person.id} action={saveStaff} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-3">
          <input type="hidden" name="id" value={person.id} />
          <input name="name" defaultValue={person.name} className="h-11 rounded-lg border border-line px-2" />
          <input value={person.email} disabled className="h-11 rounded-lg border border-line px-2" />
          <select name="role" defaultValue={person.role} className="h-11 rounded-lg border border-line px-2">{ROLES.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}</select>
          <select name="storeId" defaultValue={person.storeId || ""} className="h-11 rounded-lg border border-line px-2"><option value="">{t(lang, "admin_all_stores_opt")}</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
          <input name="password" type="password" placeholder={t(lang, "admin_new_password")} className="h-11 rounded-lg border border-line px-2" />
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="active" defaultChecked={Boolean(person.active)} /> <Tx k="admin_active" /></label>
          <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_save" /></button>
        </form>
      ))}
      <form action={saveStaff} className="grid gap-2 md:grid-cols-2">
        <input name="name" required placeholder={t(lang, "name")} className="h-11 rounded-lg border border-line px-2" />
        <input name="email" type="email" required placeholder={t(lang, "admin_email")} className="h-11 rounded-lg border border-line px-2" />
        <select name="role" className="h-11 rounded-lg border border-line px-2">{ROLES.filter((role) => role !== "owner").map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}</select>
        <input name="password" type="password" required placeholder={t(lang, "admin_password")} className="h-11 rounded-lg border border-line px-2" />
        <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_add_staff" /></button>
      </form>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold"><Tx k="admin_permissions" /></h2>
        <p className="text-sm text-steel"><Tx k="admin_perm_help" /></p>
        {ROLES.filter((role) => role !== "owner").map((role) => {
          const selected = roleGrants(role);
          return (
            <form key={role} action={saveAccess} className="rounded-2xl border border-line bg-white p-3">
              <input type="hidden" name="role" value={role} />
              <p className="mb-2 font-semibold">{t(lang, "admin_role_default", { role: roleLabel(role) })}</p>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                {STAFF_AREAS.map((area) => <label key={area} className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="area" value={area} defaultChecked={selected.has(area)} /> {areaLabel(area)}</label>)}
              </div>
              <button className="mt-2 h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_save_role" /></button>
            </form>
          );
        })}
        {people.filter((person) => person.role !== "owner").map((person) => {
          const selected = grantsFor(person.id);
          return (
            <form key={`perm-${person.id}`} action={saveAccess} className="rounded-2xl border border-line bg-white p-3">
              <input type="hidden" name="staffId" value={person.id} />
              <p className="mb-2 font-semibold">{person.name} · {roleLabel(person.role)}</p>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                {STAFF_AREAS.map((area) => <label key={area} className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="area" value={area} defaultChecked={selected.has(area)} /> {areaLabel(area)}</label>)}
              </div>
              <button className="mt-2 h-11 rounded-lg border border-line px-3 text-sm font-medium"><Tx k="admin_save_person" /></button>
            </form>
          );
        })}
      </section>
    </div>
  );
}
