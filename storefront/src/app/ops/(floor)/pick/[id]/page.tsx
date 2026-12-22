import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { PickScanner } from "@/components/ops/pick-scanner";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { confirmPickAction, shortPickAction } from "@/lib/ops/floor-actions";
import { getPickList, SHORT_REASONS } from "@/lib/ops/fulfil";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { getSqlite } from "@/lib/db";
import { readStaffLang } from "@/lib/lang-cookie";
import { t, type Lang, type MessageKey } from "@/lib/i18n";
import { translateFlash } from "@/lib/i18n/flash";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || "" : value || "";
}

const SHORT_KEY: Record<string, MessageKey> = {
  not_found: "ops_short_not_found",
  damaged: "ops_short_damaged",
  less_qty: "ops_short_less",
  other: "ops_short_other",
};

const STATUS_KEY: Record<string, MessageKey> = {
  open: "ops_st_open",
  picked: "ops_st_picked",
  short: "ops_st_short",
  cancelled: "ops_st_cancel",
};

function shortLabel(lang: Lang, code: string): string {
  return SHORT_KEY[code] ? t(lang, SHORT_KEY[code]) : code;
}

export default async function PickDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireOps("lookup");
  const lang = await readStaffLang("ops");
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
          <h1 className="text-2xl font-semibold leading-none">{list.number}</h1>
          <p className="text-base">
            {t(lang, "ops_line_done", { done, total: list.lines.length })} · {list.status === "open" ? t(lang, "ops_pick_run") : list.status}
          </p>
        </div>
        <TapLink href="/ops/pick"><Tx k="ops_list" /></TapLink>
      </div>
      <ErrorBanner message={opsErrorText(one(query.error), lang)} />
      {one(query.ok) === "line" ? <p className="text-base font-medium">{translateFlash(lang, "line")}</p> : null}
      {one(query.ok) === "short" ? <p className="text-base font-medium">{translateFlash(lang, "short")}</p> : null}
      {list.status === "done" ? (
        <div className="space-y-2 rounded-xl border border-navy bg-[#e7f3f2] p-4">
          <p className="text-xl font-semibold"><Tx k="ops_pick_done" /></p>
          <TapLink href="/ops/pack" tone="primary">
            <Tx k="ops_go_pack" />
          </TapLink>
        </div>
      ) : null}

      {current && canPick ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <PickScanner
            key={current.id}
            action={confirmPickAction}
            reasons={SHORT_REASONS.map((reason) => ({ code: reason.code, label: shortLabel(lang, reason.code) }))}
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
          <section className="space-y-2 rounded-xl border border-bad bg-white p-3">
            <h2 className="text-xl font-semibold"><Tx k="ops_none_q" /></h2>
            <p className="text-base">{t(lang, "ops_reason_help", { n: current.orderNumber })}{current.isTest ? " · TEST" : ""}</p>
            <div className="grid grid-cols-2 gap-2">
              {SHORT_REASONS.map((reason) => (
                <form key={reason.code} action={shortPickAction}>
                  <input type="hidden" name="pickListId" value={list.id} />
                  <input type="hidden" name="lineId" value={current.id} />
                  <input type="hidden" name="reason" value={reason.code} />
                  <button className={tapClass("danger", "h-auto min-h-11 w-full text-base")}>{shortLabel(lang, reason.code)}</button>
                </form>
              ))}
            </div>
          </section>
        </div>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-xl font-semibold"><Tx k="ops_bin_lines" /></h2>
        {list.lines.map((line) => (
          <article
            key={line.id}
            className={`flex flex-wrap items-center gap-3 rounded-xl border bg-white px-4 py-3 ${current?.id === line.id ? "border-navy ring-4 ring-[#cfe7e5]" : "border-line"} ${line.status !== "open" ? "opacity-70" : ""}`}
          >
            <span className="min-w-20 rounded-xl bg-navy px-3 py-2 text-center text-base font-semibold text-white">{line.locationCode || "?"}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold leading-tight">{line.productName}</span>
              {line.shadeCode ? (
                <span className="mt-0.5 flex items-center gap-1.5 text-base">
                  <span className="inline-block h-3.5 w-3.5 rounded-full border border-line" style={{ background: line.shadeHex || "#E8E6E1" }} />
                  {t(lang, "ops_shade")}: {line.shadeCode} {line.shadeName}
                </span>
              ) : null}
              <span className="block text-base">
                {line.sku || line.variantName} · {line.orderNumber}{line.isTest ? " · TEST" : ""}
                {line.shortReason ? ` · ${shortLabel(lang, line.shortReason)}` : ""}
                {line.manual ? ` · ${t(lang, "ops_by_hand")}` : ""}
              </span>
            </span>
            <span className="text-right">
              <span className="block text-xl font-semibold">
                {line.status === "open" ? line.qtyRequired : `${line.qtyPicked}/${line.qtyRequired}`}
              </span>
              <span className="block text-base font-medium">{STATUS_KEY[line.status] ? t(lang, STATUS_KEY[line.status]) : line.status}</span>
            </span>
            {line.status === "open" && canPick && current?.id !== line.id ? (
              <TapLink href={`/ops/pick/${list.id}?line=${line.id}`} className="min-h-11 text-base">
                <Tx k="ops_do_this" />
              </TapLink>
            ) : null}
          </article>
        ))}
      </section>
    </PageMain>
  );
}
