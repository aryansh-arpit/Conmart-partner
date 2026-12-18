"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { setAdminScope } from "@/lib/actions/admin-phase1";
import { staffLogout } from "@/lib/actions/admin";
import { setAcceptOrders } from "@/lib/actions/phase2";
import type { StaffSession } from "@/lib/auth";

type LinkItem = { href: string; label: string; group: string };
type City = { id: number; name: string };
type Store = { id: number; name: string; cityId: number };

function active(href: string, pathname: string, hrefs: string[]) {
  if (href === "/admin") return pathname === "/admin";
  const match = pathname === href || pathname.startsWith(`${href}/`);
  if (!match) return false;
  return !hrefs.some((other) => other !== href && other.length > href.length && other.startsWith(`${href}/`) && (pathname === other || pathname.startsWith(`${other}/`)));
}

export function AdminFrame({
  user,
  links,
  cities,
  stores,
  scope,
  accepting,
  locked,
  canToggle,
  children,
}: {
  user: StaffSession;
  links: LinkItem[];
  cities: City[];
  stores: Store[];
  scope: { cityId: number; storeId: number };
  accepting: boolean;
  locked: boolean;
  canToggle: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const city = params.get("city") ?? String(scope.cityId || 0);
  const store = params.get("store") ?? String(scope.storeId || 0);
  const [cityId, setCityId] = useState(city);
  const [storeId, setStoreId] = useState(store);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    setCityId(city);
    setStoreId(store);
  }, [city, store]);
  const visibleStores = stores.filter((item) => cityId === "0" || String(item.cityId) === cityId);
  const hrefs = links.map((link) => link.href);
  const groups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, LinkItem[]>();
    for (const link of links) {
      if (!map.has(link.group)) {
        map.set(link.group, []);
        order.push(link.group);
      }
      map.get(link.group)?.push(link);
    }
    return order.map((group) => ({ group, links: map.get(group) || [] }));
  }, [links]);
  const next = `${pathname}${params.toString() ? `?${params.toString()}` : ""}`;
  return (
    <div className="min-h-dvh bg-paper text-ink">
      {open ? <button type="button" className="fixed inset-0 z-30 bg-black/40 lg:hidden" aria-label="Close menu" onClick={() => setOpen(false)} /> : null}
      <aside className={`no-print fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-line bg-white transition-transform lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <Link href="/admin" className="display px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))] text-2xl text-navy">CONMART</Link>
        <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Admin">
          {groups.map((section) => (
            <div key={section.group} className="mb-3">
              <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-steel">{section.group}</p>
              {section.links.map((link) => (
                <Link key={link.href} href={link.href} className={`mb-1 flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold ${active(link.href, pathname, hrefs) ? "bg-navy text-white" : "text-ink"}`}>
                  {link.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-sm">
          <p className="font-semibold">{user.name}</p>
          <p className="capitalize text-steel">{user.role.replaceAll("_", " ")}</p>
          <form action={staffLogout}><button className="mt-2 h-11 w-full rounded-lg border border-line font-semibold">Log out</button></form>
        </div>
      </aside>
      <div className="lg:pl-72">
        <header className="no-print sticky top-0 z-20 border-b border-line bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2">
            <button type="button" className="h-11 rounded-lg border border-line px-3 text-sm font-semibold lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>Menu</button>
            <form action="/admin/search" className="flex min-w-[12rem] flex-1 gap-2">
              <input name="q" placeholder="Products, orders, customers" className="h-11 min-w-0 flex-1 rounded-lg border border-line px-3 text-base" />
              <button className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">Search</button>
            </form>
            <form action={setAdminScope} key={next} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="next" value={next} />
              <select name="city" value={cityId} onChange={(event) => { setCityId(event.target.value); setStoreId("0"); }} className="h-11 max-w-40 rounded-lg border border-line bg-white px-2 text-base" aria-label="City">
                <option value="0">All Cities</option>
                {cities.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              <select name="store" value={visibleStores.some((item) => String(item.id) === storeId) ? storeId : "0"} onChange={(event) => setStoreId(event.target.value)} className="h-11 max-w-44 rounded-lg border border-line bg-white px-2 text-base" aria-label="Store">
                <option value="0">All Stores</option>
                {visibleStores.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              <button className="h-11 rounded-lg border border-line px-3 text-sm font-semibold">Apply</button>
            </form>
            {canToggle ? (
              <form action={setAcceptOrders}>
                <input type="hidden" name="accept" value={accepting ? "false" : "true"} />
                <input type="hidden" name="next" value={pathname} />
                <button disabled={locked} className={`h-11 rounded-lg px-3 text-sm font-semibold ${accepting ? "bg-navy text-white" : "bg-amber text-navy"}`}>
                  Accept orders {accepting ? "on" : "off"}
                </button>
              </form>
            ) : <p className="text-sm font-semibold">Orders {accepting ? "on" : "off"}</p>}
          </div>
        </header>
        <main className="px-3 py-4 sm:px-5">{children}</main>
      </div>
    </div>
  );
}
