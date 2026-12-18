import { saveStaff } from "@/lib/actions/admin";
import { saveAccess } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { ROLES, STAFF_AREAS } from "@/lib/permissions";

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("staff.manage");
  const { ok } = await searchParams;
  const people = getSqlite().prepare("SELECT id, name, email, role, active, store_id as storeId FROM staff ORDER BY name").all() as { id: number; name: string; email: string; role: string; active: number; storeId: number | null }[];
  const grantsFor = (staffId: number) => new Set((getSqlite().prepare("SELECT perm FROM staff_permissions WHERE staff_id = ?").all(staffId) as { perm: string }[]).map((row) => row.perm));
  const roleGrants = (role: string) => new Set((getSqlite().prepare("SELECT perm FROM role_permissions WHERE role = ?").all(role) as { perm: string }[]).map((row) => row.perm));
  const stores = getSqlite().prepare("SELECT id, name FROM stores").all() as { id: number; name: string }[];
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl">Staff and roles</h1>
      <p className="text-sm text-steel">Owner, store manager, support, and rider. The shared password is only the first owner created from ADMIN_PASSWORD.</p>
      {ok ? <p className="text-sm">{ok}</p> : null}
      {people.map((person) => (
        <form key={person.id} action={saveStaff} className="grid gap-2 rounded-2xl border border-line bg-white p-3 md:grid-cols-3">
          <input type="hidden" name="id" value={person.id} />
          <input name="name" defaultValue={person.name} className="h-11 rounded-lg border border-line px-2" />
          <input value={person.email} disabled className="h-11 rounded-lg border border-line px-2" />
          <select name="role" defaultValue={person.role} className="h-11 rounded-lg border border-line px-2">{ROLES.map((role) => <option key={role} value={role}>{role.replaceAll("_", " ")}</option>)}</select>
          <select name="storeId" defaultValue={person.storeId || ""} className="h-11 rounded-lg border border-line px-2"><option value="">All stores</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
          <input name="password" type="password" placeholder="New password" className="h-11 rounded-lg border border-line px-2" />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={Boolean(person.active)} /> Active</label>
          <button className="h-11 rounded-lg bg-navy text-sm text-white">Save</button>
        </form>
      ))}
      <form action={saveStaff} className="grid gap-2 md:grid-cols-2">
        <input name="name" required placeholder="Name" className="h-11 rounded-lg border border-line px-2" />
        <input name="email" type="email" required placeholder="Email" className="h-11 rounded-lg border border-line px-2" />
        <select name="role" className="h-11 rounded-lg border border-line px-2">{ROLES.filter((role) => role !== "owner").map((role) => <option key={role}>{role}</option>)}</select>
        <input name="password" type="password" required placeholder="Password" className="h-11 rounded-lg border border-line px-2" />
        <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Add staff</button>
      </form>
      <section className="space-y-3">
        <h2 className="text-xl font-extrabold">Permissions</h2>
        <p className="text-sm text-steel">Owner always has every permission. Leave a person's boxes empty and save to fall back to the role. Existing roles keep working until you save a custom set.</p>
        {ROLES.filter((role) => role !== "owner").map((role) => {
          const selected = roleGrants(role);
          return (
            <form key={role} action={saveAccess} className="rounded-2xl border border-line bg-white p-3">
              <input type="hidden" name="role" value={role} />
              <p className="mb-2 font-semibold capitalize">{role.replaceAll("_", " ")} default</p>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                {STAFF_AREAS.map((area) => <label key={area} className="flex items-center gap-2 text-sm"><input type="checkbox" name="area" value={area} defaultChecked={selected.has(area)} /> {area.replaceAll("_", " ")}</label>)}
              </div>
              <button className="mt-2 h-11 rounded-lg bg-navy px-3 text-sm text-white">Save role</button>
            </form>
          );
        })}
        {people.filter((person) => person.role !== "owner").map((person) => {
          const selected = grantsFor(person.id);
          return (
            <form key={`perm-${person.id}`} action={saveAccess} className="rounded-2xl border border-line bg-white p-3">
              <input type="hidden" name="staffId" value={person.id} />
              <p className="mb-2 font-semibold">{person.name} · {person.role.replaceAll("_", " ")}</p>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                {STAFF_AREAS.map((area) => <label key={area} className="flex items-center gap-2 text-sm"><input type="checkbox" name="area" value={area} defaultChecked={selected.has(area)} /> {area.replaceAll("_", " ")}</label>)}
              </div>
              <button className="mt-2 h-11 rounded-lg border border-line px-3 text-sm">Save person</button>
            </form>
          );
        })}
      </section>
    </div>
  );
}
