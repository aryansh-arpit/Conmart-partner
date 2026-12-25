import { notFound } from "next/navigation";
import { PickScanner } from "@/components/ops/pick-scanner";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { confirmPickAction, shortPickAction } from "@/lib/ops/floor-actions";
import { getPickList, SHORT_REASONS } from "@/lib/ops/fulfil";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { getSqlite } from "@/lib/db";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || "" : value || "";
}

const STATUS_TEXT: Record<string, string> = { open: "baaki", picked: "✓ picked", short: "short", cancelled: "cancel" };

export default async function PickDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireOps("lookup");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const list = getPickList(Number(id));
  if (!list || list.warehouseId !== session.warehouseId) notFound();
  const query = await searchParams;
  const canPick = opsCan(session.role, "pick");
  const wanted = Number(one(query.line)) || 0;
  const open = list.lines.filter((line) => line.status === "open");
  const current = open.find((line) => line.id === wanted) || open[0] || null;
  const productId = current
    ? ((getSqlite().prepare("SELECT product_id as productId FROM variants WHERE id = ?").get(current.variantId) as { productId: number } | undefined)?.productId ?? 0)
    : 0;
  const done = list.lines.length - open.length;
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-3xl font-extrabold leading-none">{list.number}</h1>
          <p className="text-lg">
            {done}/{list.lines.length} line · {list.status === "open" ? "chal rahi" : list.status}
          </p>
        </div>
        <TapLink href="/ops/pick">List</TapLink>
      </div>
      <ErrorBanner message={opsErrorText(one(query.error))} />
      {one(query.ok) === "line" ? <p className="text-xl font-bold">Line ho gayi. Agla bin.</p> : null}
      {one(query.ok) === "short" ? <p className="text-xl font-bold">Short mark ho gaya.</p> : null}
      {list.status === "done" ? (
        <div className="space-y-2 rounded-2xl border-2 border-[#0c3d3b] bg-[#e7f3f2] p-4">
          <p className="text-2xl font-extrabold">Pick list poori ho gayi.</p>
          <TapLink href="/ops/pack" tone="primary">
            Packing par bhejo
          </TapLink>
        </div>
      ) : null}

      {current && canPick ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <PickScanner
            key={current.id}
            action={confirmPickAction}
            reasons={SHORT_REASONS.map((reason) => ({ code: reason.code, label: reason.label }))}
            line={{
              id: current.id,
              pickListId: list.id,
              locationCode: current.locationCode,
              productName: current.productName,
              variantName: current.variantName,
              sku: current.sku,
              unit: current.unit,
              qtyRequired: current.qtyRequired,
              variantId: current.variantId,
              productId,
            }}
          />
          <section className="space-y-2 rounded-2xl border-2 border-[#9d2c1a] bg-white p-3">
            <h2 className="text-xl font-extrabold">Kuch bhi nahi mila?</h2>
            <p className="text-lg">Order {current.orderNumber}{current.isTest ? " · TEST" : ""}. Reason chuno, line short ho jayegi.</p>
            <div className="grid grid-cols-2 gap-2">
              {SHORT_REASONS.map((reason) => (
                <form key={reason.code} action={shortPickAction}>
                  <input type="hidden" name="pickListId" value={list.id} />
                  <input type="hidden" name="lineId" value={current.id} />
                  <input type="hidden" name="reason" value={reason.code} />
                  <button className={tapClass("danger", "h-auto min-h-14 w-full text-lg")}>{reason.label}</button>
                </form>
              ))}
            </div>
          </section>
        </div>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-xl font-extrabold">Bin ke order mein lines</h2>
        {list.lines.map((line) => (
          <article
            key={line.id}
            className={`flex flex-wrap items-center gap-3 rounded-2xl border-2 bg-white px-4 py-3 ${current?.id === line.id ? "border-[#0c3d3b] ring-4 ring-[#cfe7e5]" : "border-black"} ${line.status !== "open" ? "opacity-70" : ""}`}
          >
            <span className="min-w-20 rounded-xl bg-[#141414] px-3 py-2 text-center text-xl font-extrabold text-white">{line.locationCode || "?"}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-xl font-extrabold leading-tight">{line.productName}</span>
              {line.shadeCode ? (
                <span className="mt-0.5 flex items-center gap-1.5 text-base font-semibold">
                  <span className="inline-block h-3.5 w-3.5 rounded-full border border-black/20" style={{ background: line.shadeHex || "#E8E6E1" }} />
                  Shade: {line.shadeCode} {line.shadeName}
                </span>
              ) : null}
              <span className="block text-base font-semibold">
                {line.sku || line.variantName} · {line.orderNumber}{line.isTest ? " · TEST" : ""}
                {line.shortReason ? ` · ${line.shortReason}` : ""}
                {line.manual ? " · haath se" : ""}
              </span>
            </span>
            <span className="text-right">
              <span className="block text-2xl font-extrabold">
                {line.status === "open" ? line.qtyRequired : `${line.qtyPicked}/${line.qtyRequired}`}
              </span>
              <span className="block text-base font-bold">{STATUS_TEXT[line.status] || line.status}</span>
            </span>
            {line.status === "open" && canPick && current?.id !== line.id ? (
              <TapLink href={`/ops/pick/${list.id}?line=${line.id}`} className="min-h-12 text-lg">
                Yeh karo
              </TapLink>
            ) : null}
          </article>
        ))}
      </section>
    </PageMain>
  );
}
