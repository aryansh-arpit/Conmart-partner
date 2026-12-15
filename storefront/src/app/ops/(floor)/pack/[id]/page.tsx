import Link from "next/link";
import { notFound } from "next/navigation";
import { ErrorBanner, PageMain, TapLink, tapClass } from "@/components/ops/ui";
import { packOrderAction } from "@/lib/ops/floor-actions";
import { getFulfilment } from "@/lib/ops/fulfil";
import { opsErrorText } from "@/lib/ops/errors";
import { opsCan } from "@/lib/ops/roles";
import { requireOps } from "@/lib/ops/session";
import { formatInr } from "@/lib/money";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] || "" : value || "";
}

export default async function PackDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireOps("lookup");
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
          <h1 className="text-3xl font-extrabold leading-none">{f.order.number}</h1>
          <p className="text-lg">
            {f.order.name} · {f.order.area || f.order.pincode} · {f.status}
          </p>
        </div>
        <TapLink href="/ops/pack">List</TapLink>
      </div>
      <ErrorBanner message={opsErrorText(one(query.error))} />
      {one(query.ok) === "packed" ? <p className="text-xl font-bold">Packed. Challan aur label print karo, phir dispatch.</p> : null}

      <section className="space-y-2">
        <h2 className="text-xl font-extrabold">Pack check</h2>
        {f.lines.map((line) => {
          const ok = line.qtyPicked === line.qtyOrdered;
          return (
            <article key={line.variantId} className={`flex items-center gap-3 rounded-2xl border-2 bg-white px-4 py-3 ${ok ? "border-black" : "border-[#9d2c1a]"}`}>
              <span className="text-3xl">{line.open ? "…" : ok ? "✓" : "!"}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-xl font-extrabold leading-tight">{line.name}</span>
                <span className="block text-base font-semibold">
                  {line.sku}
                  {line.bins ? ` · bin ${line.bins}` : ""}
                  {line.shortReasons ? ` · short: ${line.shortReasons}` : ""}
                </span>
              </span>
              <span className="text-2xl font-extrabold">
                {line.qtyPicked}/{line.qtyOrdered} <span className="text-base">{line.unit}</span>
              </span>
            </article>
          );
        })}
      </section>

      {f.status === "packed" || f.status === "dispatched" ? (
        <div className="flex flex-wrap gap-2">
          <Link href={`/ops/print/challan/${f.id}`} className={tapClass("primary")}>Challan (A4)</Link>
          <Link href={`/ops/print/challan/${f.id}?size=80`} className={tapClass("ghost")}>Challan (80mm)</Link>
          <Link href={`/ops/print/label/${f.id}`} className={tapClass("ghost")}>Label</Link>
          {f.status === "packed" && opsCan(session.role, "dispatch") ? <TapLink href="/ops/dispatch">Dispatch</TapLink> : null}
        </div>
      ) : null}
      {f.packedAt ? (
        <p className="text-lg">
          Packed by {f.packedByName} · {f.packages} packet{f.weightGrams ? ` · ${(f.weightGrams / 1000).toLocaleString("en-IN")} kg` : ""}
          {f.photoUrl ? (
            <>
              {" "}
              · <a href={f.photoUrl} className="font-bold underline">Photo</a>
            </>
          ) : null}
        </p>
      ) : null}

      {canPack && allPicked ? (
        <form action={packOrderAction} className="space-y-3 rounded-2xl border-2 border-black bg-white p-4">
          <input type="hidden" name="fulfilmentId" value={f.id} />
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-lg font-bold">
              Packet / bundle
              <input name="packages" type="number" inputMode="numeric" min={1} max={99} defaultValue={1} className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-2xl font-bold" />
            </label>
            <label className="block text-lg font-bold">
              Weight kg (optional)
              <input name="weightKg" inputMode="decimal" placeholder="0" className="mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-2xl font-bold" />
            </label>
          </div>
          <label className="block text-lg font-bold">
            Photo (optional)
            <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="mt-1 block min-h-14 w-full text-lg" />
          </label>
          {shorts.length ? (
            <label className="flex min-h-14 items-center gap-3 rounded-2xl border-2 border-[#9d2c1a] bg-[#fff1ee] px-3 text-lg font-bold">
              <input type="checkbox" name="shortAck" value="1" className="h-7 w-7" />
              {shorts.length} item kam hai. Supervisor ko bata diya, aise hi pack karo.
            </label>
          ) : null}
          <p className="text-lg">
            {f.order.paymentMethod.toUpperCase()} · order total {formatInr(f.order.totalPaise)}
          </p>
          <button className={tapClass("primary", "h-16 w-full text-2xl")}>Packed</button>
        </form>
      ) : null}
      {f.status === "picking" ? <p className="text-xl">Pick abhi chal raha hai{f.pickListNumber ? ` (${f.pickListNumber})` : ""}.</p> : null}
    </PageMain>
  );
}
