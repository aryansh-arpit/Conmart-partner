import Link from "next/link";
import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { adminFlash, adminOrderStatus } from "@/components/admin-ui";
import { saveCustomer } from "@/lib/actions/admin";
import { blockCustomer, removeAddress, saveAddress, saveNotes } from "@/lib/actions/phase23";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { customerBundle } from "@/lib/phase23-data";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr, formatWhen } from "@/lib/money";
import { staffCan } from "@/lib/phase23-read";
import { displayPhone } from "@/lib/phone";

const field = "h-11 rounded-lg border border-line px-2";

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireStaff("customers.read");
  const { id } = await params;
  const query = await searchParams;
  const lang = await readStaffLang("admin");
  const bundle = customerBundle(Number(id));
  if (!bundle) notFound();
  const { customer, orders, addresses, khata, ltv } = bundle;
  const write = staffCan(user, "customers.write");
  const cities = getSqlite().prepare("SELECT id, name FROM cities ORDER BY name").all() as { id: number; name: string }[];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl font-semibold">{customer.name || displayPhone(String(customer.phone || ""))}</h1>
      {query.ok ? <p className="text-sm">{adminFlash(lang, query.ok)}</p> : null}
      {query.error ? <p className="text-sm text-bad">{adminFlash(lang, query.error)}</p> : null}
      <p className="text-sm">{t(lang, "admin_ltv_line", { ltv: formatInr(ltv), khata: formatInr(Number(customer.khata_balance_paise)), state: customer.blocked ? t(lang, "admin_blocked") : t(lang, "admin_active") })}</p>
      {write ? (
        <form action={saveCustomer} className="grid gap-2 md:grid-cols-2">
          <input type="hidden" name="id" value={String(customer.id)} />
          <input name="name" defaultValue={String(customer.name)} className={field} />
          <input name="email" defaultValue={String(customer.email)} className={field} />
          <input name="gstin" defaultValue={String(customer.gstin)} placeholder="GSTIN" className={field} />
          <input name="limit" defaultValue={Number(customer.khata_limit_paise) / 100} placeholder={t(lang, "admin_khata_limit")} className={field} />
          <input name="adjust" placeholder={t(lang, "admin_khata_adjust")} className={field} />
          <input name="adjust_note" placeholder={t(lang, "admin_adjust_note")} className={field} />
          <button className="h-11 rounded-lg bg-coral-dk font-medium text-white"><Tx k="admin_save_customer" /></button>
        </form>
      ) : null}
      {write ? (
        <form action={blockCustomer} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white p-3">
          <input type="hidden" name="id" value={String(customer.id)} />
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="blocked" defaultChecked={Boolean(customer.blocked)} /> <Tx k="admin_block_customer" /></label>
          <button className="h-11 rounded-lg bg-navy px-3 text-sm font-medium text-white"><Tx k="admin_save_block" /></button>
          <p className="text-xs text-steel"><Tx k="admin_block_help" /></p>
        </form>
      ) : null}
      {write ? (
        <form action={saveNotes} className="space-y-2">
          <input type="hidden" name="id" value={String(customer.id)} />
          <label className="block text-sm font-medium"><Tx k="admin_internal_notes" />
            <textarea name="notes" defaultValue={String(customer.notes || "")} className="mt-1 min-h-24 w-full rounded-lg border border-line p-2 font-normal" />
          </label>
          <button className="h-11 rounded-lg border border-line px-3 text-sm font-medium"><Tx k="admin_save_notes" /></button>
        </form>
      ) : <p className="text-sm whitespace-pre-wrap">{customer.notes}</p>}
      <section className="space-y-2">
        <h2 className="font-semibold"><Tx k="admin_saved_addresses" /></h2>
        {addresses.map((address) => (
          <div key={address.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white p-3 text-sm">
            <p>{address.label ? `${address.label}: ` : ""}{address.line} {address.area} {address.pincode} {address.landmark}</p>
            {write ? <form action={removeAddress}><input type="hidden" name="id" value={address.id} /><input type="hidden" name="customerId" value={String(customer.id)} /><button className="h-11 rounded-lg border border-line px-3 font-medium"><Tx k="admin_remove" /></button></form> : null}
          </div>
        ))}
        {write ? (
          <form action={saveAddress} className="grid gap-2 md:grid-cols-3">
            <input type="hidden" name="customerId" value={String(customer.id)} />
            <input name="label" placeholder={t(lang, "admin_label")} className={field} />
            <input name="line" required placeholder={t(lang, "admin_address")} className={field} />
            <input name="area" placeholder={t(lang, "area")} className={field} />
            <input name="pincode" placeholder={t(lang, "admin_pincode")} className={field} />
            <input name="landmark" placeholder={t(lang, "landmark")} className={field} />
            <select name="cityId" className={field}><option value="">{t(lang, "admin_city")}</option>{cities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}</select>
            <button className="h-11 rounded-lg bg-navy text-sm font-medium text-white"><Tx k="admin_add_address" /></button>
          </form>
        ) : null}
      </section>
      <section>
        <h2 className="font-semibold"><Tx k="admin_order_addresses" /></h2>
        {orders.map((order) => <p key={`addr-${order.id}`} className="text-sm">{order.number}: {order.address} {order.area} {order.pincode} {order.landmark}</p>)}
      </section>
      <section>
        <h2 className="font-semibold"><Tx k="admin_orders" /></h2>
        {orders.map((order) => <p key={order.number} className="text-sm"><Link className="underline" href={`/admin/orders/${order.id}`}>{order.number}</Link> · {adminOrderStatus(lang, order.status)} · {formatInr(order.total)} · {formatWhen(order.createdAt, lang)}</p>)}
      </section>
      <section>
        <h2 className="font-semibold"><Tx k="admin_khata" /></h2>
        {khata.map((entry) => <p key={entry.createdAt + entry.note} className="text-sm">{formatWhen(entry.createdAt, lang)} · {formatInr(entry.amount)} · {entry.note}</p>)}
      </section>
    </div>
  );
}
