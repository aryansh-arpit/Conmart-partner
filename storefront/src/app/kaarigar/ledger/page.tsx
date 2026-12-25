import Link from "next/link";
import { redirect } from "next/navigation";
import { ledgerForPartner } from "@/lib/kaarigar";
import { kaarigarText } from "@/lib/kaarigar-copy";
import { currentKaarigar, kaarigarLang } from "@/lib/kaarigar-session";
import { formatInr, formatWhen } from "@/lib/money";

export default async function KaarigarLedgerPage() {
  const session = await currentKaarigar();
  if (!session.partner) redirect("/kaarigar/login");
  const lang = await kaarigarLang();
  const ledger = ledgerForPartner(session.partner.id);
  return (
    <main className="mx-auto max-w-lg space-y-4 px-4 py-5" data-testid="kaarigar-ledger">
      <Link href="/kaarigar" className="text-sm underline">← {kaarigarText(lang, "portal")}</Link>
      <h1 className="text-2xl font-semibold">{kaarigarText(lang, "ledger")}</h1>
      <section className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-2xl bg-white p-3"><p className="text-steel">{kaarigarText(lang, "pending")}</p><p className="font-semibold">{formatInr(ledger.totals.pendingPaise)}</p></div>
        <div className="rounded-2xl bg-white p-3"><p className="text-steel">{kaarigarText(lang, "approved")}</p><p className="font-semibold">{formatInr(ledger.totals.approvedPaise)}</p></div>
        <div className="rounded-2xl bg-white p-3"><p className="text-steel">{kaarigarText(lang, "paid")}</p><p className="font-semibold">{formatInr(ledger.totals.paidPaise)}</p></div>
        <div className="rounded-2xl bg-white p-3"><p className="text-steel">{kaarigarText(lang, "payable")}</p><p className="font-semibold">{formatInr(ledger.totals.payablePaise)}</p></div>
      </section>
      <ul className="space-y-2">
        {ledger.entries.map((entry) => (
          <li key={entry.id} className="rounded-2xl bg-white p-3 text-sm">
            <p className="font-medium">{entry.kind} · {entry.status} · {formatInr(entry.amountPaise)}</p>
            <p className="text-steel">{entry.note} · {formatWhen(entry.createdAt)}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
