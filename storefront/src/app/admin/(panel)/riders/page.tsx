import { payRider, saveRider } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr } from "@/lib/money";

export default async function RidersPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("riders.manage");
  const { ok } = await searchParams;
  const stores = getSqlite().prepare("SELECT id, name FROM stores").all() as { id: number; name: string }[];
  const riders = getSqlite().prepare("SELECT * FROM staff WHERE role = 'rider' ORDER BY name").all() as Record<string, string | number | null>[];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Riders</h1>
      {ok ? <p className="text-sm">{ok}</p> : null}
      {riders.map((rider) => {
        const delivered = getSqlite().prepare("SELECT COUNT(*) as n FROM orders WHERE rider_id = ? AND status = 'delivered'").get(rider.id) as { n: number };
        const paid = getSqlite().prepare("SELECT COALESCE(SUM(amount_paise),0) as n FROM rider_payouts WHERE rider_id = ?").get(rider.id) as { n: number };
        const due = delivered.n * Number(rider.commission_paise) - paid.n;
        return (
          <div key={String(rider.id)} className="space-y-2 rounded-2xl border border-line bg-white p-3">
            <form action={saveRider} className="grid gap-2 md:grid-cols-3">
              <input type="hidden" name="id" value={String(rider.id)} />
              <input name="name" defaultValue={String(rider.name)} className="h-11 rounded-lg border border-line px-2" />
              <input name="phone" defaultValue={String(rider.phone)} className="h-11 rounded-lg border border-line px-2" />
              <input name="commission" defaultValue={Number(rider.commission_paise) / 100} className="h-11 rounded-lg border border-line px-2" />
              <select name="storeId" defaultValue={String(rider.store_id || "")} className="h-11 rounded-lg border border-line px-2"><option value="">Any store</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={Boolean(rider.active)} /> Active</label>
              <button className="h-11 rounded-lg bg-navy text-sm text-white">Save</button>
            </form>
            <p className="text-sm">Delivered {delivered.n} · due {formatInr(due)}</p>
            <form action={payRider} className="flex gap-2">
              <input type="hidden" name="riderId" value={String(rider.id)} />
              <input name="amount" placeholder="Payout ₹" className="h-11 rounded-lg border border-line px-2" />
              <input name="note" placeholder="UTR / note" className="h-11 flex-1 rounded-lg border border-line px-2" />
              <button className="h-11 rounded-lg bg-amber px-3 font-semibold text-navy">Pay</button>
            </form>
          </div>
        );
      })}
      <form action={saveRider} className="grid gap-2 md:grid-cols-2">
        <input name="name" required placeholder="Name" className="h-11 rounded-lg border border-line px-2" />
        <input name="email" type="email" required placeholder="Email login" className="h-11 rounded-lg border border-line px-2" />
        <input name="phone" placeholder="Phone" className="h-11 rounded-lg border border-line px-2" />
        <input name="password" type="password" required placeholder="Password, 8+" className="h-11 rounded-lg border border-line px-2" />
        <input name="commission" placeholder="₹ per delivered order" className="h-11 rounded-lg border border-line px-2" />
        <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Add rider</button>
      </form>
    </div>
  );
}
