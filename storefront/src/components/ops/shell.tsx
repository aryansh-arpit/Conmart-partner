"use client";

import { logoutOpsAction } from "@/lib/ops/actions";
import { opsCan, roleLabel } from "@/lib/ops/roles";
import type { OpsPrincipal } from "@/lib/ops/session";
import { LanguageSwitch, useLang } from "@/components/language";
import { TapLink, tapClass } from "./ui";

export function OpsHeader({ session }: { session: OpsPrincipal }) {
  const { t, lang } = useLang();
  return (
    <header className="no-print sticky top-0 z-20 border-b border-line bg-paper">
      <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center gap-2 px-4 py-2">
        <TapLink href="/ops" tone="ghost" className="border-transparent bg-transparent px-0 text-xl font-semibold text-navy">
          {t("ops_title")}
        </TapLink>
        <p className="text-base">
          {session.warehouseCode} · {session.name.split(" ")[0]} · {roleLabel(session.role, lang)}
        </p>
        <div className="ml-auto">
          <LanguageSwitch compact />
        </div>
        <nav aria-label={t("ops_menu")} data-ops-nav="1" className="relative -mx-4 flex w-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 pb-2 *:shrink-0 [scrollbar-width:thin] sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          <TapLink href="/ops">{t("ops_home")}</TapLink>
          {opsCan(session.role, "receive") ? <TapLink href="/ops/receive">{t("ops_receive")}</TapLink> : null}
          {opsCan(session.role, "pick") || opsCan(session.role, "picklist") ? <TapLink href="/ops/pick">{t("ops_pick")}</TapLink> : null}
          {opsCan(session.role, "pack") ? <TapLink href="/ops/pack">{t("ops_pack")}</TapLink> : null}
          {opsCan(session.role, "dispatch") ? <TapLink href="/ops/dispatch">{t("ops_dispatch")}</TapLink> : null}
          {opsCan(session.role, "transfer") || opsCan(session.role, "transfer.receive") ? <TapLink href="/ops/transfers">{t("ops_transfer")}</TapLink> : null}
          <TapLink href="/ops/lookup">{t("ops_stock")}</TapLink>
          {opsCan(session.role, "approve") ? <TapLink href="/ops/receive/pending">{t("ops_approve")}</TapLink> : null}
          {opsCan(session.role, "admin.view") ? <TapLink href="/ops/admin">{t("ops_admin")}</TapLink> : null}
          {session.warehouseIds.length > 1 ? <TapLink href="/ops/switch">{t("ops_warehouse")}</TapLink> : null}
          <form action={logoutOpsAction}>
            <button className={tapClass("danger")}>{t("ops_logout")}</button>
          </form>
        </nav>
        <p className="w-full text-xs text-steel sm:hidden">{t("ops_nav_scroll")}</p>
      </div>
    </header>
  );
}
