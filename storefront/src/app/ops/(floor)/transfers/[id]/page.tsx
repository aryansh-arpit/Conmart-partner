import { notFound } from "next/navigation";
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

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || "" : value || "";
}

const LABEL: Record<string, string> = { draft: "draft", in_transit: "raste mein", received: "receive ho gaya", cancelled: "cancel" };

export default async function TransferDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireOps("lookup");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const t = getTransfer(Number(id));
  if (!t) notFound();
  const isSource = t.fromWarehouseId === session.warehouseId;
  const isDest = t.toWarehouseId === session.warehouseId;
  if (!isSource && !(isDest && t.status !== "draft")) notFound();
  const query = await searchParams;
  const canEdit = isSource && t.status === "draft" && opsCan(session.role, "transfer");
  const canReceive = isDest && t.status === "in_transit" && opsCan(session.role, "transfer.receive");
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
  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-3xl font-extrabold leading-none">{t.number}</h1>
          <p className="text-lg">
            {t.fromLabel} → {t.toLabel} · {LABEL[t.status] || t.status}
          </p>
          <p className="text-base">
            {formatWhen(t.createdAt)}
            {t.dispatchedAt ? ` · nikla ${formatWhen(t.dispatchedAt)}` : ""}
            {t.receivedAt ? ` · pahuncha ${formatWhen(t.receivedAt)}` : ""}
            {t.vehicleNo ? ` · ${t.vehicleNo}` : ""}
            {t.driverName ? ` · ${t.driverName}` : ""}
          </p>
        </div>
        <TapLink href="/ops/transfers">List</TapLink>
      </div>
      <ErrorBanner message={opsErrorText(one(query.error))} />
      {ok === "dispatched" ? <p className="text-xl font-bold">Transfer nikal gaya. Stock is warehouse se ghat gaya.</p> : null}
      {ok === "received" ? (
        <p className="text-xl font-bold">Receive ho gaya.{Number(one(query.variance)) > 0 ? ` ${one(query.variance)} kam aaya, reason save hai.` : " Sab poora aaya."}</p>
      ) : null}
      {t.note ? <p className="text-lg">Note: {t.note}</p> : null}

      <section className="space-y-2">
        <h2 className="text-xl font-extrabold">Lines</h2>
        {!t.lines.length ? <p className="text-lg">Abhi koi line nahi.</p> : null}
        {t.lines.map((line) => (
          <article key={line.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-black bg-white px-4 py-3">
            <span>
              <span className="block text-xl font-extrabold leading-tight">{line.productName}</span>
              <span className="block text-base font-semibold">
                {line.sku || line.variantName} · bin {line.fromCode || "-"}
                {line.toCode ? ` → ${line.toCode}` : ""}
                {line.varianceReason ? ` · kam: ${line.varianceReason}` : ""}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span className="text-2xl font-extrabold">
                {line.qtyReceived != null ? `${line.qtyReceived}/${line.qty}` : line.qty} <span className="text-base">{line.unit}</span>
              </span>
              {canEdit ? (
                <form action={removeTransferLineAction}>
                  <input type="hidden" name="transferId" value={t.id} />
                  <input type="hidden" name="lineId" value={line.id} />
                  <button className={tapClass("danger")}>Hatao</button>
                </form>
              ) : null}
            </span>
          </article>
        ))}
      </section>

      {canEdit ? (
        <section className="space-y-3">
          <h2 className="text-xl font-extrabold">Item add karo</h2>
          {selected ? (
            <form action={addTransferLineAction} className="space-y-3 rounded-2xl border-2 border-black bg-white p-3">
              <input type="hidden" name="transferId" value={t.id} />
              <input type="hidden" name="variantId" value={selected.id} />
              <p className="text-xl font-extrabold leading-tight">{selected.productName}</p>
              <p className="text-lg font-semibold">{selected.sku || selected.name} · {selected.unit}</p>
              {!bins.length ? <p className="text-lg font-bold text-[#9d2c1a]">Is warehouse mein iska stock nahi hai.</p> : null}
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                {bins.map((bin, index) => (
                  <label key={bin.id} className="flex min-h-14 items-center gap-2 rounded-2xl border-2 border-black px-3 text-lg font-bold">
                    <input type="radio" name="fromLocationId" value={bin.id} defaultChecked={index === 0} className="h-6 w-6" />
                    {bin.code} · {bin.free} free
                  </label>
                ))}
              </div>
              <label className="block text-lg font-bold">
                Qty
                <input name="qty" type="number" inputMode="numeric" min={1} max={100000} required className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-2xl font-bold" />
              </label>
              <button disabled={!bins.length} className={tapClass("primary", "h-14 w-full disabled:opacity-40")}>Line add karo</button>
            </form>
          ) : (
            <p className="text-lg">Search ya barcode se item chuno.</p>
          )}
          <BarcodeWedge mode="transfer" transferId={t.id} />
          <form action={`/ops/transfers/${t.id}`} className="flex gap-2">
            <input name="q" defaultValue={q} placeholder="Naam ya SKU" className="h-14 min-w-0 flex-1 rounded-2xl border-2 border-black bg-white px-4 text-xl font-bold" />
            <button className={tapClass("primary")}>Dhundo</button>
          </form>
          <div className="grid gap-2">
            {found.map((hit) => (
              <TapLink
                key={hit.id}
                href={hit.variantCount === 1 && hit.variantId ? `/ops/transfers/${t.id}?variant=${hit.variantId}&product=${hit.id}` : `/ops/transfers/${t.id}?product=${hit.id}`}
                className="h-auto min-h-14 w-full justify-start px-4 text-left text-lg"
              >
                {hit.name}
                {hit.sku ? ` · ${hit.sku}` : ""}
              </TapLink>
            ))}
          </div>
          {choices.length > 1 ? (
            <div className="grid grid-cols-2 gap-3">
              {choices.map((choice) => (
                <TapLink key={choice.id} href={`/ops/transfers/${t.id}?product=${productId}&variant=${choice.id}`} className="h-auto min-h-14 text-lg">
                  {choice.sku || choice.name} {choice.size} {choice.grade}
                </TapLink>
              ))}
            </div>
          ) : null}
          {t.lines.length ? (
            <form action={dispatchTransferAction} className="grid gap-3 rounded-2xl border-2 border-black bg-white p-4 md:grid-cols-2">
              <input type="hidden" name="transferId" value={t.id} />
              <label className="block text-lg font-bold">
                Gaadi number
                <input name="vehicleNo" maxLength={15} autoCapitalize="characters" className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-xl font-bold uppercase" />
              </label>
              <label className="block text-lg font-bold">
                Driver naam
                <input name="driverName" maxLength={60} className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-xl font-bold" />
              </label>
              <button className={tapClass("primary", "h-16 text-2xl md:col-span-2")}>Transfer bhejo (stock ghatega)</button>
            </form>
          ) : null}
          <form action={cancelTransferAction}>
            <input type="hidden" name="transferId" value={t.id} />
            <button className={tapClass("danger", "w-full")}>Draft cancel</button>
          </form>
        </section>
      ) : null}

      {canReceive ? (
        <form action={receiveTransferAction} className="space-y-3 rounded-2xl border-2 border-black bg-white p-4">
          <input type="hidden" name="transferId" value={t.id} />
          <h2 className="text-2xl font-extrabold">Receive karo</h2>
          {t.lines.map((line) => (
            <div key={line.id} className="grid gap-2 border-b-2 border-dashed border-black pb-3 md:grid-cols-[1fr_10rem_1fr]">
              <input type="hidden" name="lineId" value={line.id} />
              <p className="text-lg font-bold">
                {line.productName} <span className="block text-base font-semibold">bheja {line.qty} {line.unit}</span>
              </p>
              <label className="block text-lg font-bold">
                Aaya
                <input name={`received_${line.id}`} type="number" inputMode="numeric" min={0} max={line.qty} defaultValue={line.qty} className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-3 text-2xl font-bold" />
              </label>
              <label className="block text-lg font-bold">
                Kam hai to reason
                <input name={`reason_${line.id}`} maxLength={200} className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-3 text-xl" />
              </label>
            </div>
          ))}
          <label className="block text-lg font-bold">
            Kahan rakha
            <select name="locationId" className="mt-1 h-14 w-full rounded-2xl border-2 border-black bg-white px-3 text-xl font-bold">
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.code} · {location.name}
                </option>
              ))}
            </select>
          </label>
          <button disabled={!locations.length} className={tapClass("primary", "h-16 w-full text-2xl")}>Receive (stock badhega)</button>
        </form>
      ) : null}
    </PageMain>
  );
}
