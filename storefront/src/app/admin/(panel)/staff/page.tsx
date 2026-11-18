import { saveStaff } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { ROLES } from "@/lib/permissions";

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("staff.manage");
  const { ok } = await searchParams;
  const people = getSqlite().prepare("SELECT id, name, email, role, active, store_id as storeId FROM staff ORDER BY name").all() as { id: number; name: string; email: string; role: string; active: number; storeId: number | null }[];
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
    </div>
  );
}
