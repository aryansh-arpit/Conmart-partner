import { saveTemplate } from "@/lib/actions/admin";
import { requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatWhen } from "@/lib/money";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requireStaff("content.manage");
  const { ok } = await searchParams;
  const templates = getSqlite().prepare("SELECT * FROM notification_templates ORDER BY id").all() as Record<string, string | number>[];
  const recent = getSqlite().prepare("SELECT channel, destination, status, body, created_at as createdAt FROM outbox ORDER BY id DESC LIMIT 30").all() as { channel: string; destination: string; status: string; body: string; createdAt: string }[];
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Notifications</h1>
      {ok ? <p className="text-sm">{ok}</p> : null}
      <p className="text-sm text-steel">SMS sends only when MSG91_ORDER_TEMPLATE_ID is set. WhatsApp is a link the desk can open. Email sends when Resend is configured, otherwise it is logged here.</p>
      {templates.map((template) => (
        <form key={String(template.id)} action={saveTemplate} className="space-y-2 rounded-2xl border border-line bg-white p-3">
          <input type="hidden" name="id" value={String(template.id)} />
          <p className="text-xs uppercase text-steel">{template.channel} · {template.key}</p>
          <input name="name" defaultValue={String(template.name)} className="h-11 w-full rounded-lg border border-line px-2" />
          <textarea name="body" defaultValue={String(template.body)} className="min-h-24 w-full rounded-lg border border-line p-2" />
          <label className="text-sm"><input type="checkbox" name="active" defaultChecked={Boolean(template.active)} /> Active</label>
          <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Save template</button>
        </form>
      ))}
      <section>
        <h2 className="font-semibold">Recent</h2>
        {recent.map((row) => <p key={row.createdAt + row.body} className="text-sm">{formatWhen(row.createdAt)} · {row.channel} · {row.status} · {row.destination}<br />{row.body}</p>)}
      </section>
    </div>
  );
}
