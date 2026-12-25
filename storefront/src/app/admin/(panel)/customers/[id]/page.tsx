import Link from "next/link";
import { notFound } from "next/navigation";
import { adjustWalletAction, saveCustomer } from "@/lib/actions/admin";
import { walletView } from "@/lib/wallet";
import { randomId } from "@/lib/passwords";
import { blockCustomer, removeAddress, saveAddress, saveNotes } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { customerBundle } from "@/lib/phase23-data";
import { formatInr, formatWhen } from "@/lib/money";
import { staffCan } from "@/lib/phase23-read";
import { displayPhone } from "@/lib/phone";

const field = "h-11 rounded-lg border border-line px-2";

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireStaff("customers.read");
  const { id } = await params;
  const query = await searchParams;
  const bundle = customerBundle(Number(id));
  if (!bundle) notFound();
  const { customer, orders, addresses, khata, ltv } = bundle;
  const write = staffCan(user, "customers.write");
  const wallet = walletView(Number(customer.id), 1, 50);
  const walletKey = randomId(12);
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">{customer.name || displayPhone(String(customer.phone || ""))}</h1>
      {query.ok ? <p className="text-sm">{query.ok}</p> : null}
      {query.error ? <p className="text-sm text-bad">{query.error}</p> : null}
      <p className="text-sm">Lifetime value {formatInr(ltv)} · Khata owed {formatInr(Number(customer.khata_balance_paise))} · Wallet {formatInr(wallet.balancePaise)} · {customer.blocked ? "Blocked" : "Active"}</p>
      <section className="space-y-2 rounded-2xl border border-line bg-white p-4" data-testid="admin-wallet">
        <h2 className="font-semibold">Conmart Wallet</h2>
        <p className="text-sm">Balance {formatInr(wallet.balancePaise)}. Refunds credit this wallet. Customers cannot withdraw to a bank, card, or UPI.</p>
        {write ? (
          <form action={adjustWalletAction} className="grid gap-2 md:grid-cols-2">
            <input type="hidden" name="customerId" value={String(customer.id)} />
            <input type="hidden" name="idempotencyKey" value={walletKey} />
            <select name="type" className={field} defaultValue="credit">
              <option value="credit">Credit</option>
              <option value="debit">Debit</option>
            </select>
            <input name="amount" required placeholder="Amount ₹" className={field} />
            <input name="reason" required placeholder="Reason (required)" className={`${field} md:col-span-2`} />
            <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Adjust wallet</button>
          </form>
        ) : null}
        <ul className="space-y-1 text-sm text-steel">
          {wallet.ledger.map((row) => (
            <li key={row.id}>{formatWhen(row.createdAt)} · {row.type} · {formatInr(row.amountPaise)} · {row.reason} · {row.note} · staff {row.createdBy ?? "—"} · after {formatInr(row.balanceAfter)}</li>
          ))}
        </ul>
      </section>
      {write ? (
        <form action={saveCustomer} className="grid gap-2 md:grid-cols-2">
          <input type="hidden" name="id" value={String(customer.id)} />
          <input name="name" defaultValue={String(customer.name)} className={field} />
          <input name="email" defaultValue={String(customer.email)} className={field} />
          <input name="gstin" defaultValue={String(customer.gstin)} placeholder="GSTIN" className={field} />
          <input name="limit" defaultValue={Number(customer.khata_limit_paise) / 100} placeholder="Khata limit ₹" className={field} />
          <input name="adjust" placeholder="Khata adjustment ₹ (minus to record a payment)" className={field} />
          <input name="adjust_note" placeholder="Adjustment note" className={field} />
          <button className="h-11 rounded-lg bg-amber font-semibold text-navy">Save customer</button>
        </form>
      ) : null}
      {write ? (
        <form action={blockCustomer} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white p-3">
          <input type="hidden" name="id" value={String(customer.id)} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="blocked" defaultChecked={Boolean(customer.blocked)} /> Block this customer</label>
          <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Save block</button>
          <p className="text-xs text-steel">Blocked customers cannot log in or place orders.</p>
        </form>
      ) : null}
      {write ? (
        <form action={saveNotes} className="space-y-2">
          <input type="hidden" name="id" value={String(customer.id)} />
          <label className="block text-sm font-semibold">Internal notes
            <textarea name="notes" defaultValue={String(customer.notes || "")} className="mt-1 min-h-24 w-full rounded-lg border border-line p-2 font-normal" />
          </label>
          <button className="h-11 rounded-lg border border-line px-3 text-sm">Save notes</button>
        </form>
      ) : <p className="text-sm whitespace-pre-wrap">{customer.notes}</p>}
      <section className="space-y-2">
        <h2 className="font-semibold">Saved addresses</h2>
        {addresses.map((address) => (
          <div key={address.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white p-3 text-sm">
            <p>{address.label ? `${address.label}: ` : ""}{address.line} {address.area} {address.pincode} {address.landmark}</p>
            {write ? <form action={removeAddress}><input type="hidden" name="id" value={address.id} /><input type="hidden" name="customerId" value={String(customer.id)} /><button className="h-11 rounded-lg border border-line px-3">Remove</button></form> : null}
          </div>
        ))}
        {write ? (
          <form action={saveAddress} className="grid gap-2 md:grid-cols-3">
            <input type="hidden" name="customerId" value={String(customer.id)} />
            <input name="label" placeholder="Label" className={field} />
            <input name="line" required placeholder="Address" className={field} />
            <input name="area" placeholder="Area" className={field} />
            <input name="pincode" placeholder="Pincode" className={field} />
            <input name="landmark" placeholder="Landmark" className={field} />
            <select name="cityId" className={field}><option value="">City</option>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
            <button className="h-11 rounded-lg bg-navy text-sm text-white">Add address</button>
          </form>
        ) : null}
      </section>
      <section>
        <h2 className="font-semibold">Order addresses</h2>
        {orders.map((order) => <p key={`addr-${order.id}`} className="text-sm">{order.number}: {order.address} {order.area} {order.pincode} {order.landmark}</p>)}
      </section>
      <section>
        <h2 className="font-semibold">Orders</h2>
        {orders.map((order) => <p key={order.number} className="text-sm"><Link className="underline" href={`/admin/orders/${order.id}`}>{order.number}</Link> · {order.status} · {formatInr(order.total)} · {formatWhen(order.createdAt)}</p>)}
      </section>
      <section>
        <h2 className="font-semibold">Khata</h2>
        {khata.map((entry) => <p key={entry.createdAt + entry.note} className="text-sm">{formatWhen(entry.createdAt)} · {formatInr(entry.amount)} · {entry.note}</p>)}
      </section>
    </div>
  );
}
