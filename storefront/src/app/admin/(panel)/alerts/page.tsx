import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { listSlaAlerts, slaOpenCount } from "@/lib/sla/engine";
import { emailStatusLabel } from "@/lib/sla/mailer";
import { ackSlaAlertAction, resolveSlaAlertAction } from "@/lib/actions/sla";
import { runSlaTick } from "@/lib/sla/engine";

export const dynamic = "force-dynamic";

export default async function SlaAlertsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireStaff("orders.read");
  await runSlaTick({ holder: `admin-page-${process.pid}` });
  const query = await searchParams;
  const rows = listSlaAlerts();
  const email = emailStatusLabel();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display text-4xl">Live order alerts</h1>
          <p className="text-sm text-steel">Stuck live orders. Repeats every few minutes until the stage moves on. Test orders are skipped.</p>
        </div>
        <p className="rounded-full bg-white px-3 py-1 text-sm font-semibold">{slaOpenCount()} open · {email}</p>
      </div>
      {query.ok ? <p className="rounded-xl bg-white px-3 py-2 text-sm">{query.ok}</p> : null}
      {query.error ? <p className="text-sm text-bad">{query.error}</p> : null}
      {email === "email not configured" ? (
        <p className="rounded-2xl border border-line bg-white p-3 text-sm">Email not configured. Alerts still show here. Turn on SLA emails in Settings and set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and ALERT_FROM_EMAIL to send.</p>
      ) : null}
      <p className="text-sm"><Link href="/admin/alerts/preview" className="font-semibold text-navy">Preview sample email</Link> · <Link href="/admin/exceptions" className="font-semibold text-navy">OMS exceptions</Link></p>
      {!rows.length ? <p>No stuck live orders.</p> : null}
      {rows.map((row) => (
        <article key={row.id} className="space-y-2 rounded-2xl border border-line bg-white p-3">
          <p className="font-semibold">
            <Link href={`/admin/orders/${row.orderId}`} className="text-navy">{row.orderNumber}</Link>
            {" · "}
            {row.rule.replaceAll("_", " ")}
            {row.escalated ? " · escalated" : ""}
          </p>
          <p className="text-sm">{row.reason}</p>
          <p className="text-sm text-steel">
            {row.city} · {row.warehouse || "warehouse"} · {row.stage} · stuck {row.minutesStuck} min · notified {row.notifyCount} · responsible {row.responsible}
          </p>
          {row.acknowledgedUntil ? <p className="text-sm text-steel">Acknowledged until {row.acknowledgedUntil}</p> : null}
          <div className="flex flex-wrap gap-2">
            <form action={ackSlaAlertAction}>
              <input type="hidden" name="id" value={row.id} />
              <button className="h-11 rounded-lg bg-navy px-3 text-sm text-white">Acknowledge</button>
            </form>
            <form action={resolveSlaAlertAction}>
              <input type="hidden" name="id" value={row.id} />
              <button className="h-11 rounded-lg border border-line px-3 text-sm">Resolve</button>
            </form>
          </div>
        </article>
      ))}
    </div>
  );
}
