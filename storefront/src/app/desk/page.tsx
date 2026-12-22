import { LanguageSwitch, Tx } from "@/components/language";
import { TestTag } from "@/components/test-tag";
import { acceptOrder } from "@/lib/actions/admin";
import { bootstrap } from "@/lib/bootstrap";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatInr, formatWhen } from "@/lib/money";
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";
import { translateFlash } from "@/lib/i18n/flash";

export const dynamic = "force-dynamic";

export default async function OpsPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  bootstrap();
  const user = await requireStaff("ops");
  const lang = await readStaffLang("desk");
  const { ok } = await searchParams;
  const rows = getSqlite()
    .prepare(`SELECT id, number, guest_name as name, guest_phone as phone, address_line as address, pincode, total_paise as total, created_at as createdAt, status, is_test as isTest
      FROM orders WHERE status = 'placed' AND (@store = 0 OR store_id = @store OR store_id IS NULL) ORDER BY id`)
    .all({ store: user.storeId || 0 }) as { id: number; number: string; name: string; phone: string; address: string; pincode: string; total: number; createdAt: string; status: string; isTest: number }[];
  return (
    <main className="mx-auto min-h-dvh max-w-lg space-y-3 bg-paper px-4 py-4 text-base">
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-2xl font-semibold"><Tx k="desk_title" /></h1>
        <LanguageSwitch compact />
      </div>
      <p className="text-base text-steel"><Tx k="desk_help" vars={{ name: user.name }} /></p>
      {ok ? <p className="text-base">{translateFlash(lang, ok)}</p> : null}
      {!rows.length ? <p><Tx k="desk_empty" /></p> : null}
      {rows.map((order) => (
        <article key={order.id} className="cm-card p-3">
          <p className="font-semibold">{order.number}<TestTag on={order.isTest} /> · {formatInr(order.total)}</p>
          <p className="text-base">{order.name} · {order.phone}</p>
          <p className="text-base">{order.address} {order.pincode}</p>
          <p className="text-sm text-steel">{formatWhen(order.createdAt, lang)}</p>
          <form action={acceptOrder} className="mt-2">
            <input type="hidden" name="id" value={order.id} />
            <button className="h-12 w-full rounded-xl bg-navy font-medium text-white"><Tx k="desk_accept" /></button>
          </form>
        </article>
      ))}
    </main>
  );
}
