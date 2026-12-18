import Link from "next/link";
import { handoverCash, payPartner, saveRate } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { settlementRows, codLedger } from "@/lib/phase23-data";
import { formatInr, formatWhen } from "@/lib/money";

const field = "h-11 rounded-lg border border-line px-2";

export default async function SettlementsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("riders.manage");
  const query = await searchParams;
  const rows = settlementRows(0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="display text-4xl">Rider settlements</h1>
        <Link className="text-sm underline" href="/admin/riders">Riders</Link>
      </div>
      {query.ok ? <p className="text-sm">{query.ok}</p> : null}
      {query.error ? <p className="text-sm text-bad">{query.error}</p> : null}
      <p className="text-sm text-steel">COD collected on delivered orders, cash handed over, and delivery pay from the base rate plus distance, peak, and tier incentives.</p>
      {rows.map((rider) => {
        const ledger = codLedger(rider.id);
        return (
          <article key={rider.id} className="space-y-2 rounded-2xl border border-line bg-white p-3 text-sm">
            <p className="font-semibold">{rider.name} · {rider.city} · {rider.deliveries} deliveries</p>
            <p>Collected {formatInr(rider.collected)} · Handed over {formatInr(rider.handed)} · Cash in hand {formatInr(rider.pendingCash)}</p>
            <p>Earned {formatInr(rider.earned)} (base {formatInr(rider.earnedParts.base)} · distance {formatInr(rider.earnedParts.distance)} · time {formatInr(rider.earnedParts.time)} · tier {formatInr(rider.earnedParts.tier)}) · Paid {formatInr(rider.paid)} · Due {formatInr(rider.due)}</p>
            <form action={saveRate} className="flex flex-wrap gap-2">
              <input type="hidden" name="riderId" value={rider.id} />
              <input name="rate" defaultValue={rider.baseRate / 100} placeholder="₹ per delivery" className={field} />
              <button className="h-11 rounded-lg bg-navy px-3 text-white">Save base rate</button>
            </form>
            <form action={handoverCash} className="flex flex-wrap gap-2">
              <input type="hidden" name="riderId" value={rider.id} />
              <input name="amount" placeholder="Cash handed over ₹" className={field} />
              <input name="note" placeholder="Note" className={field} />
              <button className="h-11 rounded-lg bg-amber px-3 font-semibold text-navy">Record handover</button>
            </form>
            <form action={payPartner} className="flex flex-wrap gap-2">
              <input type="hidden" name="riderId" value={rider.id} />
              <input name="amount" placeholder="Payout ₹" className={field} />
              <input name="note" placeholder="UTR / note" className={field} />
              <button className="h-11 rounded-lg border border-line px-3">Record payout</button>
            </form>
            <ul className="text-xs text-steel">{ledger.map((entry) => <li key={entry.createdAt + entry.kind + entry.amount}>{formatWhen(entry.createdAt)} · {entry.kind} · {formatInr(entry.amount)} · {entry.note} · {entry.actor}</li>)}</ul>
          </article>
        );
      })}
    </div>
  );
}
