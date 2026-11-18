import Link from "next/link";
import { staffLogout } from "@/lib/actions/admin";
import type { StaffSession } from "@/lib/auth";
import { ADMIN_NAV, can } from "@/lib/permissions";

export const inputClass = "h-11 w-full rounded-lg border border-line bg-white px-3 text-base";
export const buttonClass = "h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white";

export function AdminShell({ user, children, notice }: { user: StaffSession; children: React.ReactNode; notice?: string }) {
  const links = ADMIN_NAV.filter((item) => can(user.role, item.perm));
  return (
    <div className="min-h-dvh bg-paper">
      <header className="no-print border-b border-line bg-navy text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/admin" className="display text-2xl">CONMART desk</Link>
          <div className="flex items-center gap-3 text-sm">
            <span>{user.name} · {user.role.replaceAll("_", " ")}</span>
            <form action={staffLogout}><button className="rounded-lg bg-white/10 px-3 py-2">Log out</button></form>
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 pb-3 text-sm">
          {links.map((item) => (
            <Link key={item.href} href={item.href} className="shrink-0 rounded-full bg-white/10 px-3 py-1.5">{item.label}</Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-4">
        {notice ? <p className="mb-3 rounded-xl bg-white px-3 py-2 text-sm">{notice}</p> : null}
        {children}
      </main>
    </div>
  );
}

export function Notice({ ok, error }: { ok?: string; error?: string }) {
  if (!ok && !error) return null;
  return <p className={`mb-3 rounded-xl px-3 py-2 text-sm ${error ? "bg-red-50 text-bad" : "bg-white"}`}>{error ? `Could not save (${error})` : ok}</p>;
}
