import { notFound } from "next/navigation";
import { BarcodeWedge } from "@/components/ops/barcode-wedge";
import { QtyPad } from "@/components/ops/qty-pad";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { addGrnLineAction, approveGrnAction, rejectGrnAction, removeGrnLineAction, submitGrnAction } from "@/lib/ops/actions";
import { listLocations, productsInCategory, searchOpsProducts, variantBrief, variantsForProduct } from "@/lib/ops/catalog";
import { opsErrorText } from "@/lib/ops/errors";
import { getGrn } from "@/lib/ops/grn";
import { listRootCategories } from "@/lib/read";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || "" : value || "";
}

export default async function GrnDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireOps();
  const { id: rawId } = await params;
  if (!/^\d+$/.test(rawId)) notFound();
  const grn = getGrn(Number(rawId));
  if (!grn || grn.warehouseId !== session.warehouseId) notFound();
  const canReceive = opsCan(session.role, "receive");
  const canApprove = opsCan(session.role, "approve");
  if (grn.status === "draft" && !canReceive) notFound();
  if (grn.status !== "draft" && !canReceive && !canApprove) notFound();
  const query = await searchParams;
  const q = one(query.q).slice(0, 40);
  const cat = Number(one(query.cat)) || 0;
  const productId = Number(one(query.product)) || 0;
  const variantId = Number(one(query.variant)) || 0;
  const categories = grn.status === "draft" ? listRootCategories() : [];
  const found = q ? searchOpsProducts(q) : cat ? productsInCategory(cat) : [];
  const choices = productId ? variantsForProduct(productId) : [];
  const selectedId = variantId || (choices.length === 1 ? choices[0].id : 0);
  const selected = selectedId ? variantBrief(selectedId) : null;
  const locations = grn.status === "submitted" && canApprove ? listLocations(session.warehouseId) : [];
  const bins = locations.filter((location) => location.kind === "bin");
  const racks = locations.filter((location) => location.kind === "rack");

  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-3xl font-extrabold leading-none">{grn.number}</h1>
          <p className="text-lg">
            {grn.supplierName}
            {grn.poNumber ? ` · ${grn.poNumber}` : ""} · {grn.status}
          </p>
        </div>
        <TapLink href="/ops/receive">List</TapLink>
      </div>
      <ErrorBanner message={opsErrorText(one(query.error))} />
      {one(query.ok) === "submitted" ? <p className="text-xl font-bold">Submit ho gaya. Supervisor approve karega.</p> : null}
      {one(query.ok) === "approved" ? (
        <p className="text-xl font-bold">Stock {grn.putawayCode || "location"} par lag gaya.</p>
      ) : null}
      {one(query.ok) === "rejected" ? <p className="text-xl font-bold">Reject ho gaya. Stock nahi badla.</p> : null}
      {grn.rejectReason ? <p className="text-xl">Reason: {grn.rejectReason}</p> : null}

      {grn.lines.length ? (
        <section className="space-y-2">
          <h2 className="text-xl font-extrabold">Lines</h2>
          {grn.lines.map((line) => (
          <article key={line.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-black bg-white px-4 py-3">
            <div>
              <p className="text-2xl font-extrabold">{line.productName}</p>
              <p className="text-lg font-semibold">
                {line.sku || line.variantName} · achha {line.qtyReceived} · damage {line.qtyDamaged} · short {line.qtyShort} {line.unit}
              </p>
              {line.photoUrl ? (
                <a href={line.photoUrl} className="text-lg font-bold underline">
                  Photo
                </a>
              ) : null}
            </div>
            {grn.status === "draft" && canReceive ? (
              <form action={removeGrnLineAction}>
                <input type="hidden" name="grnId" value={grn.id} />
                <input type="hidden" name="lineId" value={line.id} />
                <button className={tapClass("danger")}>Hatao</button>
              </form>
            ) : null}
          </article>
        ))}
        </section>
      ) : null}

      {grn.status === "draft" && canReceive ? (
        <section className="space-y-3">
          <h2 className="text-xl font-extrabold">Item add karo</h2>
          {selected ? (
            <form action={addGrnLineAction} className="space-y-2 rounded-2xl border-2 border-black bg-white p-3">
              <input type="hidden" name="grnId" value={grn.id} />
              <input type="hidden" name="variantId" value={selected.id} />
              <p className="text-xl font-extrabold leading-tight">{selected.productName}</p>
              <p className="text-lg font-semibold leading-tight">
                {selected.sku || selected.name} {selected.size} {selected.grade} · {selected.unit}
              </p>
              <QtyPad />
              <button className={tapClass("primary", "h-14 w-full text-xl")}>Line add karo</button>
              <label className="block text-lg font-bold">
                Photo (optional)
                <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="mt-1 block min-h-14 w-full text-lg" />
              </label>
              <label className="block text-lg font-bold">
                Photo link (optional)
                <input name="photoUrl" placeholder="https://" className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-xl" />
              </label>
            </form>
          ) : (
            <p className="text-xl">Pehle category, search, ya barcode se item chuno.</p>
          )}
          <BarcodeWedge mode="grn" grnId={grn.id} />
          <form action={`/ops/receive/${grn.id}`} className="flex gap-2">
            <input
              name="q"
              defaultValue={q}
              placeholder="Naam ya SKU"
              className="h-14 min-w-0 flex-1 rounded-2xl border-2 border-black bg-white px-4 text-xl font-bold"
            />
            <button className={tapClass("primary")}>Dhundo</button>
          </form>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {categories.map((category) => (
              <TapLink key={category.id} href={`/ops/receive/${grn.id}?cat=${category.id}`} className="h-auto min-h-14 px-3 py-3 text-lg">
                {category.name}
              </TapLink>
            ))}
          </div>
          <div className="grid gap-2">
            {found.map((hit) => (
              <TapLink
                key={hit.id}
                href={hit.variantCount === 1 && hit.variantId ? `/ops/receive/${grn.id}?variant=${hit.variantId}&product=${hit.id}` : `/ops/receive/${grn.id}?product=${hit.id}`}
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
                <TapLink key={choice.id} href={`/ops/receive/${grn.id}?product=${productId}&variant=${choice.id}`} className="h-auto min-h-14 text-lg">
                  {choice.sku || choice.name} {choice.size} {choice.grade}
                </TapLink>
              ))}
            </div>
          ) : null}
          <form action={submitGrnAction}>
            <input type="hidden" name="grnId" value={grn.id} />
            <button className={tapClass("primary", "h-16 w-full text-2xl")}>Submit karo</button>
          </form>
        </section>
      ) : null}

      {grn.status === "submitted" && canApprove ? (
        <section className="space-y-4">
          <h2 className="text-2xl font-extrabold">Approve — stock kahan daalna hai</h2>
          <div className="grid grid-cols-2 gap-3">
            {[...bins, ...racks].map((location) => (
              <form key={location.id} action={approveGrnAction}>
                <input type="hidden" name="grnId" value={grn.id} />
                <input type="hidden" name="locationId" value={location.id} />
                <button className={tapClass("primary", "h-16 w-full flex-col text-xl")}>
                  {location.code}
                  <span className="text-base font-semibold">{location.name}</span>
                </button>
              </form>
            ))}
          </div>
          <form action={rejectGrnAction} className="space-y-3">
            <input type="hidden" name="grnId" value={grn.id} />
            <label className="block text-xl font-bold">
              Reject reason
              <input name="reason" required minLength={2} className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-xl" />
            </label>
            <button className={tapClass("danger", "h-16 w-full text-2xl")}>Reject</button>
          </form>
        </section>
      ) : null}
    </PageMain>
  );
}
