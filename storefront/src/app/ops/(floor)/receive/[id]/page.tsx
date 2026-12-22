import { notFound } from "next/navigation";
import { Tx } from "@/components/language";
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
import { readStaffLang } from "@/lib/lang-cookie";
import { t } from "@/lib/i18n";
import { displayGrnStatus } from "@/lib/i18n/status";
import { translateFlash } from "@/lib/i18n/flash";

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
  const lang = await readStaffLang("ops");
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
  const ok = one(query.ok);

  return (
    <PageMain>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold leading-none">{grn.number}</h1>
          <p className="text-base">
            {grn.supplierName}
            {grn.poNumber ? ` · ${grn.poNumber}` : ""} · {displayGrnStatus(lang, grn.status)}
          </p>
        </div>
        <TapLink href="/ops/receive"><Tx k="ops_list" /></TapLink>
      </div>
      <ErrorBanner message={opsErrorText(one(query.error), lang)} />
      {ok === "submitted" ? <p className="text-base font-medium">{translateFlash(lang, ok)}</p> : null}
      {ok === "approved" ? (
        <p className="text-base font-medium">{translateFlash(lang, ok, { location: grn.putawayCode || t(lang, "ops_location") })}</p>
      ) : null}
      {ok === "rejected" ? <p className="text-base font-medium">{translateFlash(lang, ok)}</p> : null}
      {grn.rejectReason ? <p className="text-base">{t(lang, "ops_reason")}: {grn.rejectReason}</p> : null}

      {grn.lines.length ? (
        <section className="space-y-2">
          <h2 className="text-xl font-semibold"><Tx k="ops_lines" /></h2>
          {grn.lines.map((line) => (
          <article key={line.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3">
            <div>
              <p className="text-xl font-semibold">{line.productName}</p>
              <p className="text-base">
                {line.sku || line.variantName} · {t(lang, "ops_good")} {line.qtyReceived} · {t(lang, "ops_damage")} {line.qtyDamaged} · {t(lang, "ops_short")} {line.qtyShort} {line.unit}
              </p>
              {line.photoUrl ? (
                <a href={line.photoUrl} className="text-base font-medium underline">
                  <Tx k="ops_photo" />
                </a>
              ) : null}
            </div>
            {grn.status === "draft" && canReceive ? (
              <form action={removeGrnLineAction}>
                <input type="hidden" name="grnId" value={grn.id} />
                <input type="hidden" name="lineId" value={line.id} />
                <button className={tapClass("danger")}><Tx k="ops_remove" /></button>
              </form>
            ) : null}
          </article>
        ))}
        </section>
      ) : null}

      {grn.status === "draft" && canReceive ? (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold"><Tx k="ops_add_item" /></h2>
          {selected ? (
            <form action={addGrnLineAction} className="space-y-2 rounded-xl border border-line bg-white p-3">
              <input type="hidden" name="grnId" value={grn.id} />
              <input type="hidden" name="variantId" value={selected.id} />
              <p className="text-base font-semibold leading-tight">{selected.productName}</p>
              <p className="text-base leading-tight">
                {selected.sku || selected.name} {selected.size} {selected.grade} · {selected.unit}
              </p>
              <QtyPad />
              <button className={tapClass("primary", "h-11 w-full text-base")}><Tx k="ops_add_line" /></button>
              <label className="block text-base font-medium">
                <Tx k="ops_photo_optional" />
                <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="mt-1 block min-h-11 w-full text-base" />
              </label>
              <label className="block text-base font-medium">
                <Tx k="ops_photo_url" />
                <input name="photoUrl" placeholder="https://" className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base" />
              </label>
            </form>
          ) : (
            <p className="text-base"><Tx k="ops_choose_item" /></p>
          )}
          <BarcodeWedge mode="grn" grnId={grn.id} />
          <form action={`/ops/receive/${grn.id}`} className="flex gap-2">
            <input
              name="q"
              defaultValue={q}
              placeholder={t(lang, "ops_name_sku")}
              className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-white px-4 text-base font-medium"
            />
            <button className={tapClass("primary")}><Tx k="ops_search" /></button>
          </form>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {categories.map((category) => (
              <TapLink key={category.id} href={`/ops/receive/${grn.id}?cat=${category.id}`} className="h-auto min-h-11 px-3 py-3 text-base">
                {category.name}
              </TapLink>
            ))}
          </div>
          <div className="grid gap-2">
            {found.map((hit) => (
              <TapLink
                key={hit.id}
                href={hit.variantCount === 1 && hit.variantId ? `/ops/receive/${grn.id}?variant=${hit.variantId}&product=${hit.id}` : `/ops/receive/${grn.id}?product=${hit.id}`}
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
                <TapLink key={choice.id} href={`/ops/receive/${grn.id}?product=${productId}&variant=${choice.id}`} className="h-auto min-h-11 text-base">
                  {choice.sku || choice.name} {choice.size} {choice.grade}
                </TapLink>
              ))}
            </div>
          ) : null}
          <form action={submitGrnAction}>
            <input type="hidden" name="grnId" value={grn.id} />
            <button className={tapClass("primary", "h-11 w-full text-base")}><Tx k="ops_submit" /></button>
          </form>
        </section>
      ) : null}

      {grn.status === "submitted" && canApprove ? (
        <section className="space-y-4">
          <h2 className="text-xl font-semibold"><Tx k="ops_approve_stock" /></h2>
          <div className="grid grid-cols-2 gap-3">
            {[...bins, ...racks].map((location) => (
              <form key={location.id} action={approveGrnAction}>
                <input type="hidden" name="grnId" value={grn.id} />
                <input type="hidden" name="locationId" value={location.id} />
                <button className={tapClass("primary", "h-16 w-full flex-col text-base")}>
                  {location.code}
                  <span className="text-base font-medium">{location.name}</span>
                </button>
              </form>
            ))}
          </div>
          <form action={rejectGrnAction} className="space-y-3">
            <input type="hidden" name="grnId" value={grn.id} />
            <label className="block text-base font-medium">
              <Tx k="ops_reject_reason" />
              <input name="reason" required minLength={2} className="mt-1 h-11 w-full rounded-xl border border-line px-4 text-base" />
            </label>
            <button className={tapClass("danger", "h-11 w-full text-base")}><Tx k="ops_reject" /></button>
          </form>
        </section>
      ) : null}
    </PageMain>
  );
}
