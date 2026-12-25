import { requireStaff } from "@/lib/auth";
import { renderSampleEmailHtml } from "@/lib/sla/engine";

export const dynamic = "force-dynamic";

export default async function SlaEmailPreviewPage() {
  await requireStaff("orders.read");
  const html = renderSampleEmailHtml();
  return (
    <div className="space-y-4">
      <h1 className="display text-4xl">Sample alert email</h1>
      <p className="text-sm text-steel">Internal staff mail. Customers never receive this.</p>
      <iframe title="Sample SLA email" className="min-h-[640px] w-full rounded-2xl border border-line bg-white" srcDoc={html} />
    </div>
  );
}
