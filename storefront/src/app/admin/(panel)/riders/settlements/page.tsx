import Link from "next/link";
import { handoverCash, payPartner, saveRate } from "@/lib/actions/phase23";
import { readCheckoutLang, requireStaff } from "@/lib/auth";
import { riderCashRows } from "@/lib/cod-collection";
import { settlementRows } from "@/lib/phase23-data";
import { formatInr, formatWhen } from "@/lib/money";

const field = "h-11 rounded-lg border border-line px-2";

const COPY = {
  en: {
    title: "Rider cash settlement",
    intro: "Cash collected on COD deliveries stays with the rider until it is marked deposited. Mismatched amounts are flagged.",
    pending: "Cash pending",
    collected: "Collected",
    settled: "Deposited",
    mismatch: "COD mismatches",
    order: "Order",
    expected: "Expected",
    collectedAmt: "Collected",
    difference: "Difference",
    rider: "Rider",
    time: "Time",
    settle: "Mark deposited",
    amount: "Amount ₹",
    note: "Note",
    history: "History",
    riders: "Riders",
  },
  hi: {
    title: "राइडर नकद सेटलमेंट",
    intro: "कैश ऑन डिलीवरी की नकदी राइडर के पास रहती है जब तक जमा दर्ज न हो। ऑर्डर कुल से अलग राशि चिह्नित होती है।",
    pending: "बाकी नकद",
    collected: "ली गई",
    settled: "जमा",
    mismatch: "COD अंतर",
    order: "ऑर्डर",
    expected: "अपेक्षित",
    collectedAmt: "ली गई",
    difference: "अंतर",
    rider: "राइडर",
    time: "समय",
    settle: "जमा दर्ज करें",
    amount: "राशि ₹",
    note: "नोट",
    history: "इतिहास",
    riders: "राइडर्स",
  },
  hinglish: {
    title: "Rider cash settlement",
    intro: "COD delivery ki cash rider ke paas rehti hai jab tak deposit mark na ho. Order total se alag amount flag hoti hai.",
    pending: "Pending cash",
    collected: "Collected",
    settled: "Deposited",
    mismatch: "COD mismatches",
    order: "Order",
    expected: "Expected",
    collectedAmt: "Collected",
    difference: "Difference",
    rider: "Rider",
    time: "Time",
    settle: "Deposit mark karein",
    amount: "Amount ₹",
    note: "Note",
    history: "History",
    riders: "Riders",
  },
};

export default async function SettlementsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("riders.manage");
  const query = await searchParams;
  const lang = await readCheckoutLang();
  const copy = COPY[lang];
  const cash = riderCashRows(0);
  const pay = settlementRows(0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-3xl sm:text-4xl">{copy.title}</h1>
        <Link className="text-sm underline" href="/admin/riders">{copy.riders}</Link>
      </div>
      {query.ok ? <p className="text-sm">{query.ok}</p> : null}
      {query.error ? <p className="text-sm text-bad">{query.error}</p> : null}
      <p className="text-sm text-steel">{copy.intro}</p>
      {cash.map((rider) => {
        const earned = pay.find((row) => row.id === rider.id);
        return (
          <article key={rider.id} className="space-y-2 rounded-2xl border border-line bg-white p-3 text-sm">
            <p className="font-semibold">{rider.name} · {rider.city}</p>
            <p>{copy.collected} {formatInr(rider.collectedPaise)} · {copy.settled} {formatInr(rider.settledPaise)} · {copy.pending} {formatInr(rider.pendingCashPaise)}</p>
            {earned ? <p>Earned {formatInr(earned.earned)} · Paid {formatInr(earned.paid)} · Due {formatInr(earned.due)}</p> : null}
            {rider.mismatches.length ? (
              <div className="overflow-x-auto rounded-xl bg-[#fdf0ec] p-2 text-xs text-bad">
                <p className="mb-1 font-semibold">{copy.mismatch}</p>
                <table className="w-full text-left">
                  <thead>
                    <tr>
                      <th className="pr-2">{copy.order}</th>
                      <th className="pr-2">{copy.expected}</th>
                      <th className="pr-2">{copy.collectedAmt}</th>
                      <th className="pr-2">{copy.difference}</th>
                      <th className="pr-2">{copy.rider}</th>
                      <th>{copy.time}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rider.mismatches.map((row) => (
                      <tr key={row.id}>
                        <td className="pr-2">{row.number}</td>
                        <td className="pr-2">{formatInr(row.expectedPaise ?? row.totalPaise)}</td>
                        <td className="pr-2">{formatInr(row.collectedPaise)}</td>
                        <td className="pr-2">{formatInr(row.differencePaise ?? row.collectedPaise - row.totalPaise)}</td>
                        <td className="pr-2">{row.riderName || rider.name}</td>
                        <td>{row.collectedAt ? formatWhen(row.collectedAt) : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {earned ? (
              <form action={saveRate} className="flex flex-wrap gap-2">
                <input type="hidden" name="riderId" value={rider.id} />
                <input name="rate" defaultValue={earned.baseRate / 100} placeholder="₹ per delivery" className={field} />
                <button className="h-11 rounded-lg bg-navy px-3 text-white">Save base rate</button>
              </form>
            ) : null}
            <form action={handoverCash} className="flex flex-wrap gap-2">
              <input type="hidden" name="riderId" value={rider.id} />
              <input name="amount" placeholder={copy.amount} className={field} />
              <input name="note" placeholder={copy.note} className={field} />
              <button className="h-11 rounded-lg bg-amber px-3 font-semibold text-navy">{copy.settle}</button>
            </form>
            {earned ? (
              <form action={payPartner} className="flex flex-wrap gap-2">
                <input type="hidden" name="riderId" value={rider.id} />
                <input name="amount" placeholder="Payout ₹" className={field} />
                <input name="note" placeholder="UTR / note" className={field} />
                <button className="h-11 rounded-lg border border-line px-3">Record payout</button>
              </form>
            ) : null}
            <p className="text-xs font-semibold">{copy.history}</p>
            <ul className="text-xs text-steel">{rider.history.map((entry) => <li key={entry.id}>{formatWhen(entry.createdAt)} · {entry.kind} · {formatInr(entry.amountPaise)} · {entry.note} · {entry.actor}</li>)}</ul>
          </article>
        );
      })}
    </div>
  );
}
