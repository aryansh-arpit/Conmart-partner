import { logoutOpsAction } from "@/lib/ops/actions";
import { opsCan, roleLabel } from "@/lib/ops/roles";
import type { OpsPrincipal } from "@/lib/ops/session";
import { TapLink, tapClass } from "./ui";

export function OpsHeader({ session }: { session: OpsPrincipal }) {
  return (
    <header className="no-print sticky top-0 z-20 border-b-2 border-black bg-[#fffdf8]">
      <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center gap-2 px-4 py-2">
        <TapLink href="/ops" tone="ghost" className="border-transparent bg-transparent px-0 text-2xl">
          Conmart Ops
        </TapLink>
        <p className="text-lg font-semibold">
          {session.warehouseCode} · {session.name.split(" ")[0]} · {roleLabel(session.role)}
        </p>
        <nav aria-label="Ops menu" className="-mx-4 flex w-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 pb-1 *:shrink-0 sm:mx-0 sm:ml-auto sm:w-auto sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          <TapLink href="/ops">Home</TapLink>
          {opsCan(session.role, "receive") ? <TapLink href="/ops/receive">Receive</TapLink> : null}
          {opsCan(session.role, "pick") || opsCan(session.role, "picklist") ? <TapLink href="/ops/pick">Pick</TapLink> : null}
          {opsCan(session.role, "pack") ? <TapLink href="/ops/pack">Pack</TapLink> : null}
          {opsCan(session.role, "dispatch") ? <TapLink href="/ops/dispatch">Dispatch</TapLink> : null}
          {opsCan(session.role, "dispatch") ? <TapLink href="/ops/handover">Handover</TapLink> : null}
          {opsCan(session.role, "transfer") || opsCan(session.role, "transfer.receive") ? <TapLink href="/ops/transfers">Transfer</TapLink> : null}
          <TapLink href="/ops/lookup">Stock</TapLink>
          <TapLink href="/ops/cycle-count">Count</TapLink>
          {opsCan(session.role, "approve") ? <TapLink href="/ops/receive/pending">Approve</TapLink> : null}
          {opsCan(session.role, "admin.view") ? <TapLink href="/ops/admin">Admin</TapLink> : null}
          {session.warehouseIds.length > 1 ? <TapLink href="/ops/switch">Warehouse</TapLink> : null}
          <form action={logoutOpsAction}>
            <button className={tapClass("danger")}>Logout</button>
          </form>
        </nav>
      </div>
    </header>
  );
}
