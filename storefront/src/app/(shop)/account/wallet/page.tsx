import type { Metadata } from "next";
import Link from "next/link";
import { CustomerLogin } from "@/components/customer-login";
import { readCheckoutLang } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { formatInr, formatWhen } from "@/lib/money";
import { shopContext } from "@/lib/shop-context";
import { walletView } from "@/lib/wallet";

export const metadata: Metadata = { robots: "noindex,follow" };

export default async function WalletPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const shop = await shopContext();
  const lang = await readCheckoutLang();
  if (!shop.customer) {
    return (
      <div className="mx-auto max-w-md">
        <CustomerLogin next="/account/wallet" />
      </div>
    );
  }
  const query = await searchParams;
  const page = Math.max(1, Number(query.page) || 1);
  const view = walletView(shop.customer.id, page, 20);
  return (
    <div className="mx-auto max-w-lg space-y-4 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px)+16px)] md:pb-8" data-testid="wallet-page">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold text-navy">{t(lang, "wallet_title")}</h1>
        <Link href="/account" className="text-sm font-medium text-navy">{t(lang, "nav_account")}</Link>
      </div>
      <section className="rounded-2xl border border-line bg-white p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-steel">{t(lang, "wallet_balance")}</p>
        <p className="mt-1 text-3xl font-extrabold text-navy" data-testid="wallet-balance">{formatInr(view.balancePaise)}</p>
        <p className="mt-2 text-sm text-steel">{t(lang, "wallet_help")}</p>
        {!view.enabled ? <p className="mt-2 text-sm text-bad">Wallet checkout is switched off. Balance stays on this account.</p> : null}
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">{t(lang, "wallet_history")}</h2>
        {!view.ledger.length ? <p className="text-sm text-steel">{t(lang, "wallet_empty")}</p> : null}
        {view.ledger.map((row) => (
          <div key={row.id} className="rounded-2xl border border-line bg-white p-3 text-sm">
            <div className="flex justify-between gap-3">
              <span className="font-semibold">{row.type === "credit" ? t(lang, "wallet_credit") : t(lang, "wallet_debit")} · {row.reason}</span>
              <span className={row.type === "credit" ? "font-semibold text-ok" : "font-semibold"}>{row.type === "credit" ? "+" : "−"}{formatInr(row.amountPaise)}</span>
            </div>
            <p className="mt-1 text-steel">{formatWhen(row.createdAt)} · {formatInr(row.balanceAfter)}</p>
            {row.note ? <p className="text-steel">{row.note}</p> : null}
          </div>
        ))}
      </section>
    </div>
  );
}
