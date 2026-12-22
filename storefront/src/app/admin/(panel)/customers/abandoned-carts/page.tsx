import Link from "next/link";
import { Tx } from "@/components/language";
import { requireStaff } from "@/lib/auth";
import { listAbandonedCarts } from "@/lib/phase23-data";
import { whatsappHref } from "@/lib/phase23";
import { t } from "@/lib/i18n";
import { readStaffLang } from "@/lib/lang-cookie";
import { formatInr, formatWhen } from "@/lib/money";
import { displayPhone } from "@/lib/phone";

export default async function AbandonedCartsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireStaff("customers.read");
  const lang = await readStaffLang("admin");
  const page = Number((await searchParams).page || 1) || 1;
  const { rows, total, pages } = listAbandonedCarts(page);
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl font-semibold"><Tx k="admin_abandoned" /></h1>
      <p className="text-sm text-steel">{t(lang, "admin_abandoned_help", { n: total })}</p>
      {rows.map((row) => {
        const text = `Namaste${row.name ? ` ${row.name}` : ""}, aapke Conmart cart mein ${row.items} item${row.items === 1 ? "" : "s"} (${formatInr(row.value)}) abhi bhi pada hai. Order complete karna ho to bataiye.`;
        const href = row.phone ? whatsappHref(row.phone, text) : null;
        return (
          <article key={row.id} className="space-y-1 rounded-2xl border border-line bg-white p-3 text-sm">
            <p className="font-semibold">{row.name || t(lang, "admin_guest")} {row.phone ? `· ${displayPhone(row.phone)}` : ""} {row.city ? `· ${row.city}` : ""}</p>
            <p>{t(lang, "admin_cart_line", { items: row.items, value: formatInr(row.value), when: formatWhen(row.updatedAt, lang) })}</p>
            <ul>{row.lines.map((line) => <li key={line.name}>{line.qty} × {line.name}</li>)}</ul>
            {href ? <a className="inline-flex h-11 items-center font-medium text-navy underline" href={href} target="_blank" rel="noreferrer"><Tx k="admin_wa_follow" /></a> : <p className="text-steel"><Tx k="admin_no_cart_phone" /></p>}
          </article>
        );
      })}
      <div className="flex gap-3 text-sm font-medium">
        {page > 1 ? <Link className="underline" href={`/admin/customers/abandoned-carts?page=${page - 1}`}><Tx k="admin_prev" /></Link> : null}
        <span>{t(lang, "admin_page_of", { page, pages })}</span>
        {page < pages ? <Link className="underline" href={`/admin/customers/abandoned-carts?page=${page + 1}`}><Tx k="admin_next" /></Link> : null}
      </div>
    </div>
  );
}
