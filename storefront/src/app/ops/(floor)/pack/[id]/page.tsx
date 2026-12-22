import Link from "next/link";
import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { packOrderAction } from "@/lib/ops/floor-actions";
import { getFulfilment } from "@/lib/ops/fulfil";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { formatInr } from "@/lib/money";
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

function shortLabels(lang: Lang, codes: string): string {
  return codes
    .split(",")
    .map((code) => code.trim())
    .filter(Boolean)
    .map((code) => (SHORT_KEY[code] ? t(lang, SHORT_KEY[code]) : code))
    .join(", ");
}

export default async function PackDetailPage({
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
  const f = getFulfilment(Number(id));
  if (!f || f.warehouseId !== session.warehouseId) notFound();
  const query = await searchParams;
  const canPack = opsCan(session.role, "pack");
  const shorts = f.lines.filter((line) => line.qtyPicked < line.qtyOrdered);
  const openLines = f.lines.some((line) => line.open > 0);
  const allPicked = f.status === "picked" && !openLines;
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold leading-none">{f.order.number}</h1>
          <p className="text-base">
            {f.order.name} · {f.order.area || f.order.pincode} · {f.status}
          </p>
        </div>
        <TapLink href="/ops/pack"><Tx k="ops_list" /></TapLink>
      </div>
      <ErrorBanner message={opsErrorText(one(query.error), lang)} />
      {one(query.ok) === "packed" ? <p className="text-base font-medium">{translateFlash(lang, "packed")}</p> : null}

      <section className="space-y-2">
        <h2 className="text-xl font-semibold"><Tx k="ops_pack_check" /></h2>
        {f.lines.map((line) => {
          const ok = line.qtyPicked === line.qtyOrdered;
          return (
            <article key={line.variantId} className={`flex items-center gap-3 rounded-xl border bg-white px-4 py-3 ${ok ? "border-line" : "border-bad"}`}>
              <span className="text-3xl">{line.open ? "…" : ok ? "✓" : "!"}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold leading-tight">{line.name}</span>
                <span className="block text-base">
                  {line.sku}
                  {line.bins ? ` · ${t(lang, "ops_bin_code", { code: line.bins })}` : ""}
                  {line.shortReasons ? ` · ${t(lang, "ops_short")}: ${shortLabels(lang, line.shortReasons)}` : ""}
                </span>
              </span>
              <span className="text-xl font-semibold">
                {line.qtyPicked}/{line.qtyOrdered} <span className="text-base">{line.unit}</span>
              </span>
            </article>
          );
        })}
      </section>

      {f.status === "packed" || f.status === "dispatched" ? (
        <div className="flex flex-wrap gap-2">
          <Link href={`/ops/print/challan/${f.id}`} className={tapClass("primary")}><Tx k="ops_challan_a4" /></Link>
          <Link href={`/ops/print/challan/${f.id}?size=80`} className={tapClass("ghost")}><Tx k="ops_challan_80" /></Link>
          <Link href={`/ops/print/label/${f.id}`} className={tapClass("ghost")}><Tx k="ops_label" /></Link>
          {f.status === "packed" && opsCan(session.role, "dispatch") ? <TapLink href="/ops/dispatch"><Tx k="ops_dispatch" /></TapLink> : null}
        </div>
      ) : null}
      {f.packedAt ? (
        <p className="text-base">
          {t(lang, "ops_packed_by", { name: f.packedByName || "" })} · {t(lang, "ops_packet_n", { n: f.packages })}{f.weightGrams ? ` · ${t(lang, "ops_kg", { n: (f.weightGrams / 1000).toLocaleString("en-IN") })}` : ""}
          {f.photoUrl ? (
            <>
              {" "}
              · <a href={f.photoUrl} className="font-medium underline"><Tx k="ops_photo" /></a>
            </>
          ) : null}
        </p>
      ) : null}

      {canPack && allPicked ? (
        <form action={packOrderAction} className="space-y-3 rounded-xl border border-line bg-white p-4">
          <input type="hidden" name="fulfilmentId" value={f.id} />
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-base font-medium">
              <Tx k="ops_packet" />
              <input name="packages" type="number" inputMode="numeric" min={1} max={99} defaultValue={1} className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium" />
            </label>
            <label className="block text-base font-medium">
              <Tx k="ops_weight_opt" />
              <input name="weightKg" inputMode="decimal" placeholder="0" className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium" />
            </label>
          </div>
          <label className="block text-base font-medium">
            <Tx k="ops_photo_optional" />
            <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="mt-1 block min-h-11 w-full text-base" />
          </label>
          {shorts.length ? (
            <label className="flex min-h-11 items-center gap-3 rounded-xl border border-bad bg-[#fff1ee] px-3 text-base font-medium">
              <input type="checkbox" name="shortAck" value="1" className="h-7 w-7" />
              {t(lang, "ops_short_pack", { n: shorts.length })}
            </label>
          ) : null}
          <p className="text-base">
            {f.order.paymentMethod.toUpperCase()} · {t(lang, "ops_order_total", { amount: formatInr(f.order.totalPaise) })}
          </p>
          <button className={tapClass("primary", "h-11 w-full text-base")}><Tx k="ops_packed" /></button>
        </form>
      ) : null}
      {f.status === "picking" ? <p className="text-base"><Tx k="ops_pick_running_now" />{f.pickListNumber ? ` (${f.pickListNumber})` : ""}.</p> : null}
    </PageMain>
  );
}
