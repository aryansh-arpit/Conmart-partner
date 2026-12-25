import Link from "next/link";
import { redirect } from "next/navigation";
import { logout } from "@/lib/actions/store";
import { listQuotes, ledgerForPartner, percentFromBps } from "@/lib/kaarigar";
import { kaarigarText } from "@/lib/kaarigar-copy";
import { currentKaarigar, kaarigarLang } from "@/lib/kaarigar-session";
import { formatInr } from "@/lib/money";
import { KaarigarLangSwitch } from "@/components/kaarigar-lang";

export default async function KaarigarHomePage() {
  const session = await currentKaarigar();
  if (!session.customer) redirect("/kaarigar/login");
  const lang = await kaarigarLang();
  if (!session.partner) {
    return (
      <main className="mx-auto max-w-md space-y-3 px-4 py-8">
        <h1 className="text-2xl font-semibold">{kaarigarText(lang, "portal")}</h1>
        <p className="text-sm text-bad">{kaarigarText(lang, "notPartner")}</p>
        <form action={logout}><button className="text-sm underline">{kaarigarText(lang, "logout")}</button></form>
      </main>
    );
  }
  const quotes = listQuotes(session.partner.id);
  const ledger = ledgerForPartner(session.partner.id);
  return (
    <main className="mx-auto max-w-lg space-y-4 px-4 py-5" data-testid="kaarigar-portal">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-navy">Conmart</p>
          <h1 className="text-2xl font-semibold">{session.partner.name}</h1>
          <p className="text-sm text-steel">{session.partner.code} · {percentFromBps(session.partner.discountBps)}% off · {percentFromBps(session.partner.commissionBps)}% commission</p>
        </div>
        <KaarigarLangSwitch lang={lang} />
      </div>
      <p className="rounded-2xl bg-white p-3 text-sm">{kaarigarText(lang, "pitch", { pct: percentFromBps(session.partner.discountBps) })}</p>
      <div className="grid grid-cols-2 gap-2">
        <Link href="/kaarigar/quotes/new" className="rounded-2xl bg-amber px-3 py-4 text-center font-semibold text-navy" data-testid="kaarigar-new-quote">{kaarigarText(lang, "newQuote")}</Link>
        <Link href="/kaarigar/ledger" className="rounded-2xl bg-navy px-3 py-4 text-center font-semibold text-white">{kaarigarText(lang, "ledger")}</Link>
      </div>
      <section className="grid grid-cols-3 gap-2 text-center text-sm">
        <div className="rounded-2xl bg-white p-3"><p className="text-steel">{kaarigarText(lang, "pending")}</p><p className="font-semibold">{formatInr(ledger.totals.pendingPaise)}</p></div>
        <div className="rounded-2xl bg-white p-3"><p className="text-steel">{kaarigarText(lang, "approved")}</p><p className="font-semibold">{formatInr(ledger.totals.approvedPaise)}</p></div>
        <div className="rounded-2xl bg-white p-3"><p className="text-steel">{kaarigarText(lang, "paid")}</p><p className="font-semibold">{formatInr(ledger.totals.paidPaise)}</p></div>
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">{kaarigarText(lang, "myQuotes")}</h2>
        {!quotes.length ? <p className="text-sm text-steel">{kaarigarText(lang, "emptyQuotes")}</p> : null}
        {quotes.map((quote) => (
          <Link key={quote.id} href={`/kaarigar/quotes/${quote.id}`} className="block rounded-2xl bg-white p-3">
            <p className="font-medium">{quote.customerName || quote.token.slice(0, 8)}</p>
            <p className="text-sm text-steel">{kaarigarText(lang, quote.status as "sent" | "opened" | "ordered" | "expired")} · {formatInr(quote.totalPaise)}</p>
          </Link>
        ))}
      </section>
      <div className="flex justify-between text-sm">
        <Link href="/" className="underline">{kaarigarText(lang, "home")}</Link>
        <form action={logout}><button className="underline">{kaarigarText(lang, "logout")}</button></form>
      </div>
    </main>
  );
}
