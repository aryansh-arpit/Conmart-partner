import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
import { BarcodeWedge } from "@/components/ops/barcode-wedge";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import {
  addTransferLineAction,
  cancelTransferAction,
  dispatchTransferAction,
  receiveTransferAction,
  removeTransferLineAction,
} from "@/lib/ops/floor-actions";
import { listLocations, searchOpsProducts, variantBrief, variantsForProduct } from "@/lib/ops/catalog";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { binsWithStock, getTransfer } from "@/lib/ops/transfers";
import { formatWhen } from "@/lib/money";
import { readStaffLang } from "@/lib/lang-cookie";
import { t, type MessageKey } from "@/lib/i18n";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || "" : value || "";
}

const STATUS_KEY: Record<string, MessageKey> = {
  draft: "ops_st_draft",
  in_transit: "ops_st_transit",
  received: "ops_st_received",
  cancelled: "ops_st_cancelled",
};

export default async function TransferDetailPage({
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
  const transfer = getTransfer(Number(id));
  if (!transfer) notFound();
  const isSource = transfer.fromWarehouseId === session.warehouseId;
  const isDest = transfer.toWarehouseId === session.warehouseId;
  if (!isSource && !(isDest && transfer.status !== "draft")) notFound();
  const query = await searchParams;
  const canEdit = isSource && transfer.status === "draft" && opsCan(session.role, "transfer");
  const canReceive = isDest && transfer.status === "in_transit" && opsCan(session.role, "transfer.receive");
  const q = one(query.q).slice(0, 40);
  const productId = Number(one(query.product)) || 0;
  const variantId = Number(one(query.variant)) || 0;
  const found = canEdit && q ? searchOpsProducts(q) : [];
  const choices = canEdit && productId ? variantsForProduct(productId) : [];
  const selectedId = variantId || (choices.length === 1 ? choices[0].id : 0);
  const selected = canEdit && selectedId ? variantBrief(selectedId) : null;
  const bins = selected ? binsWithStock(session.warehouseId, selected.id) : [];
  const locations = canReceive ? listLocations(session.warehouseId) : [];
  const ok = one(query.ok);
  const variance = Number(one(query.variance)) || 0;
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold leading-none">{transfer.number}</h1>
          <p className="text-base">
            {transfer.fromLabel} → {transfer.toLabel} · {STATUS_KEY[transfer.status] ? t(lang, STATUS_KEY[transfer.status]) : transfer.status}
          </p>
          <p className="text-base">
            {formatWhen(transfer.createdAt, lang)}
            {transfer.dispatchedAt ? ` · ${t(lang, "ops_left_at", { when: formatWhen(transfer.dispatchedAt, lang) })}` : ""}
            {transfer.receivedAt ? ` · ${t(lang, "ops_in_at", { when: formatWhen(transfer.receivedAt, lang) })}` : ""}
            {transfer.vehicleNo ? ` · ${transfer.vehicleNo}` : ""}
            {transfer.driverName ? ` · ${transfer.driverName}` : ""}
          </p>
        </div>
        <TapLink href="/ops/transfers"><Tx k="ops_list" /></TapLink>
      </div>
      <ErrorBanner message={opsErrorText(one(query.error), lang)} />
      {ok === "dispatched" ? <p className="text-base font-medium">{t(lang, "ops_ok_transfer_out")}</p> : null}
      {ok === "received" ? (
        <p className="text-base font-medium">{t(lang, "ops_ok_transfer_in")}{variance > 0 ? ` ${t(lang, "ops_var_n", { n: variance })}` : ` ${t(lang, "ops_all_came")}`}</p>
      ) : null}
      {transfer.note ? <p className="text-base">{t(lang, "ops_note")}: {transfer.note}</p> : null}

      <section className="space-y-2">
        <h2 className="text-xl font-semibold"><Tx k="ops_lines" /></h2>
        {!transfer.lines.length ? <p className="text-base"><Tx k="ops_no_line" /></p> : null}
        {transfer.lines.map((line) => (
          <article key={line.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3">
            <span>
              <span className="block text-base font-semibold leading-tight">{line.productName}</span>
              <span className="block text-base">
                {line.sku || line.variantName} · {t(lang, "ops_bin_code", { code: line.fromCode || "-" })}
                {line.toCode ? ` → ${line.toCode}` : ""}
                {line.varianceReason ? ` · ${t(lang, "ops_less", { reason: line.varianceReason })}` : ""}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span className="text-xl font-semibold">
                {line.qtyReceived != null ? `${line.qtyReceived}/${line.qty}` : line.qty} <span className="text-base">{line.unit}</span>
              </span>
              {canEdit ? (
                <form action={removeTransferLineAction}>
                  <input type="hidden" name="transferId" value={transfer.id} />
                  <input type="hidden" name="lineId" value={line.id} />
                  <button className={tapClass("danger")}><Tx k="ops_remove" /></button>
                </form>
              ) : null}
            </span>
          </article>
        ))}
      </section>

      {canEdit ? (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold"><Tx k="ops_add_item" /></h2>
          {selected ? (
            <form action={addTransferLineAction} className="space-y-3 rounded-xl border border-line bg-white p-3">
              <input type="hidden" name="transferId" value={transfer.id} />
              <input type="hidden" name="variantId" value={selected.id} />
              <p className="text-base font-semibold leading-tight">{selected.productName}</p>
              <p className="text-base">{selected.sku || selected.name} · {selected.unit}</p>
              {!bins.length ? <p className="text-base font-medium text-bad"><Tx k="ops_no_item_stock" /></p> : null}
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                {bins.map((bin, index) => (
                  <label key={bin.id} className="flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-base font-medium">
                    <input type="radio" name="fromLocationId" value={bin.id} defaultChecked={index === 0} className="h-6 w-6" />
                    {bin.code} · {t(lang, "ops_free_n", { n: bin.free })}
                  </label>
                ))}
              </div>
              <label className="block text-base font-medium">
                <Tx k="ops_qty" />
                <input name="qty" type="number" inputMode="numeric" min={1} max={100000} required className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium" />
              </label>
              <button disabled={!bins.length} className={tapClass("primary", "h-11 w-full disabled:opacity-40")}><Tx k="ops_add_line" /></button>
            </form>
          ) : (
            <p className="text-base"><Tx k="ops_search_scan" /></p>
          )}
          <BarcodeWedge mode="transfer" transferId={transfer.id} />
          <form action={`/ops/transfers/${transfer.id}`} className="flex gap-2">
            <input name="q" defaultValue={q} placeholder={t(lang, "ops_name_sku")} className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-white px-4 text-base font-medium" />
            <button className={tapClass("primary")}><Tx k="ops_search" /></button>
          </form>
          <div className="grid gap-2">
            {found.map((hit) => (
              <TapLink
                key={hit.id}
                href={hit.variantCount === 1 && hit.variantId ? `/ops/transfers/${transfer.id}?variant=${hit.variantId}&product=${hit.id}` : `/ops/transfers/${transfer.id}?product=${hit.id}`}
                className="h-auto min-h-11 w-full justify-start px-4 text-left text-base"
              >
                {hit.name}
                {hit.sku ? ` · ${hit.sku}` : ""}
              </TapLink>
            ))}
          </div>
          {choices.length > 1 ? (
            <div className="grid grid-cols-2 gap-3">
              {choices.map((choice) => (
                <TapLink key={choice.id} href={`/ops/transfers/${transfer.id}?product=${productId}&variant=${choice.id}`} className="h-auto min-h-11 text-base">
                  {choice.sku || choice.name} {choice.size} {choice.grade}
                </TapLink>
              ))}
            </div>
          ) : null}
          {transfer.lines.length ? (
            <form action={dispatchTransferAction} className="grid gap-3 rounded-xl border border-line bg-white p-4 md:grid-cols-2">
              <input type="hidden" name="transferId" value={transfer.id} />
              <label className="block text-base font-medium">
                <Tx k="ops_vehicle_no" />
                <input name="vehicleNo" maxLength={15} autoCapitalize="characters" className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium uppercase" />
              </label>
              <label className="block text-base font-medium">
                <Tx k="ops_driver" />
                <input name="driverName" maxLength={60} className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium" />
              </label>
              <button className={tapClass("primary", "h-11 text-base md:col-span-2")}><Tx k="ops_send_transfer" /></button>
            </form>
          ) : null}
          <form action={cancelTransferAction}>
            <input type="hidden" name="transferId" value={transfer.id} />
            <button className={tapClass("danger", "w-full")}><Tx k="ops_cancel_draft" /></button>
          </form>
        </section>
      ) : null}

      {canReceive ? (
        <form action={receiveTransferAction} className="space-y-3 rounded-xl border border-line bg-white p-4">
          <input type="hidden" name="transferId" value={transfer.id} />
          <h2 className="text-xl font-semibold"><Tx k="ops_receive_transfer" /></h2>
          {transfer.lines.map((line) => (
            <div key={line.id} className="grid gap-2 border-b border-dashed border-line pb-3 md:grid-cols-[1fr_10rem_1fr]">
              <input type="hidden" name="lineId" value={line.id} />
              <p className="text-base font-medium">
                {line.productName} <span className="block text-base">{t(lang, "ops_sent", { n: line.qty, unit: line.unit })}</span>
              </p>
              <label className="block text-base font-medium">
                <Tx k="ops_came" />
                <input name={`received_${line.id}`} type="number" inputMode="numeric" min={0} max={line.qty} defaultValue={line.qty} className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-base font-medium" />
              </label>
              <label className="block text-base font-medium">
                <Tx k="ops_short_reason" />
                <input name={`reason_${line.id}`} maxLength={200} className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-base" />
              </label>
            </div>
          ))}
          <label className="block text-base font-medium">
            <Tx k="ops_put_where" />
            <select name="locationId" className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-base font-medium">
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.code} · {location.name}
                </option>
              ))}
            </select>
          </label>
          <button disabled={!locations.length} className={tapClass("primary", "h-11 w-full text-base")}><Tx k="ops_recv_up" /></button>
        </form>
      ) : null}
    </PageMain>
  );
}
