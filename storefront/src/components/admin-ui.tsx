import { Suspense } from "react";
import { AdminFrame } from "@/components/admin-shell";
import { acceptOrdersLockedOff, ordersAccepted } from "@/lib/accept-orders";
import { resolveAdminScope } from "@/lib/admin-scope";
import type { StaffSession } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { staffCan } from "@/lib/phase23-read";
import { ADMIN_NAV } from "@/lib/permissions";

export const inputClass = "h-11 w-full rounded-lg border border-line bg-white px-3 text-base";
export const buttonClass = "h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white";

export async function AdminShell({ user, children }: { user: StaffSession; children: React.ReactNode }) {
  const scope = await resolveAdminScope({});
  const cities = getSqlite().prepare(`SELECT id, name FROM cities ORDER BY name`).all() as { id: number; name: string }[];
  const stores = getSqlite().prepare(`SELECT id, name, city_id as cityId FROM stores ORDER BY name`).all() as { id: number; name: string; cityId: number }[];
  const links = ADMIN_NAV.filter((item) => staffCan(user, item.perm)).map((item) => ({ href: item.href, label: item.label, group: item.group }));
  return (
    <Suspense fallback={<div className="min-h-dvh bg-paper px-4 py-4">{children}</div>}>
      <AdminFrame user={user} links={links} cities={cities} stores={stores} scope={scope} accepting={ordersAccepted()} locked={acceptOrdersLockedOff()} canToggle={staffCan(user, "settings.manage")}>
        {children}
      </AdminFrame>
    </Suspense>
  );
}

export function Notice({ ok, error }: { ok?: string; error?: string }) {
  if (!ok && !error) return null;
  return <p className={`mb-3 rounded-xl px-3 py-2 text-sm ${error ? "bg-red-50 text-bad" : "bg-white"}`}>{error ? `Could not save (${error})` : ok}</p>;
}
