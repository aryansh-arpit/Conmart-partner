import { requireStaff } from "@/lib/auth";
import { listAdminSupport } from "@/lib/support-cases";
import { formatWhen } from "@/lib/money";
import { replySupportCase } from "@/lib/actions/support-admin";

export default async function SupportInboxPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("orders.read");
  const { ok } = await searchParams;
  const cases = listAdminSupport();
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Support</h1>
      <p className="text-sm text-steel">Customer cases are tied to orders. Replies go by email. This inbox does not show a phone number.</p>
      {ok ? <p className="text-sm">{ok}</p> : null}
      {!cases.length ? <p>No support cases yet.</p> : null}
      {cases.map((row) => (
        <article key={row.id} className="space-y-2 rounded-2xl border border-line bg-white p-3">
          <p className="font-semibold">{row.subject} · {row.orderNumber} · {row.status}</p>
          <p className="text-xs text-steel">{formatWhen(row.createdAt)} · {row.channel}</p>
          {row.messages.map((message) => (
            <p key={message.id} className="text-sm"><span className="font-semibold">{message.authorKind}:</span> {message.body}</p>
          ))}
          <form action={replySupportCase} className="flex flex-wrap gap-2">
            <input type="hidden" name="id" value={row.id} />
            <input name="reply" placeholder="Reply" className="h-11 min-w-[12rem] flex-1 rounded-lg border border-line px-2" />
            <select name="status" defaultValue={row.status} className="h-11 rounded-lg border border-line px-2">
              <option value="open">Open</option>
              <option value="pending">Pending</option>
              <option value="closed">Closed</option>
            </select>
            <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Save</button>
          </form>
        </article>
      ))}
    </div>
  );
}
