import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { listAbandonedCarts } from "@/lib/phase23-data";
import { whatsappHref } from "@/lib/phase23";
import { formatInr, formatWhen } from "@/lib/money";
import { displayPhone } from "@/lib/phone";

export default async function AbandonedCartsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireStaff("customers.read");
  const page = Number((await searchParams).page || 1) || 1;
  const { rows, total, pages } = listAbandonedCarts(page);
  return (
    <div className="space-y-3">
      <h1 className="display text-4xl">Abandoned carts</h1>
      <p className="text-sm text-steel">{total} active carts with items. WhatsApp opens a draft message. Nothing is sent automatically.</p>
      {rows.map((row) => {
        const text = `Namaste${row.name ? ` ${row.name}` : ""}, aapke Conmart cart mein ${row.items} item${row.items === 1 ? "" : "s"} (${formatInr(row.value)}) abhi bhi pada hai. Order complete karna ho to bataiye.`;
        const href = row.phone ? whatsappHref(row.phone, text) : null;
        return (
          <article key={row.id} className="space-y-1 rounded-2xl border border-line bg-white p-3 text-sm">
            <p className="font-semibold">{row.name || "Guest"} {row.phone ? `· ${displayPhone(row.phone)}` : ""} {row.city ? `· ${row.city}` : ""}</p>
            <p>{row.items} items · {formatInr(row.value)} · updated {formatWhen(row.updatedAt)}</p>
            <ul>{row.lines.map((line) => <li key={line.name}>{line.qty} × {line.name}</li>)}</ul>
            {href ? <a className="inline-flex h-11 items-center font-semibold text-navy underline" href={href} target="_blank" rel="noreferrer">WhatsApp follow-up</a> : <p className="text-steel">No phone on this cart.</p>}
          </article>
        );
      })}
      <div className="flex gap-3 text-sm">
        {page > 1 ? <Link className="underline" href={`/admin/customers/abandoned-carts?page=${page - 1}`}>Previous</Link> : null}
        <span>Page {page} of {pages}</span>
        {page < pages ? <Link className="underline" href={`/admin/customers/abandoned-carts?page=${page + 1}`}>Next</Link> : null}
      </div>
    </div>
  );
}
