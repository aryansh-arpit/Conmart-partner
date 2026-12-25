import { TestTag } from "@/components/test-tag";
import { ErrorBanner, PageMain, tapClass } from "@/components/ops/ui";
import { listDeliveryRiders } from "@/lib/admin-phase1";
import { warehouseLink } from "@/lib/ops/reservations";
import { handoverOpsAction } from "@/lib/ops/floor-actions";
import { opsErrorText } from "@/lib/ops/errors";
import { requireOps } from "@/lib/ops/session";
import { getSqlite } from "@/lib/db";
import { formatInr, formatWhen } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function OpsHandoverPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const session = await requireOps("dispatch");
  const query = await searchParams;
  const link = warehouseLink(session.warehouseId);
  const sqlite = getSqlite();
  const rows = link
    ? (sqlite
        .prepare(
          `SELECT o.id, o.number, o.guest_name as name, o.area, o.pincode, o.total_paise as totalPaise, o.created_at as createdAt,
                  o.delivery_rider_id as riderId, o.delivery_status as deliveryStatus, COALESCE(o.is_test, 0) as isTest,
                  COALESCE(o.handed_over_at, '') as handedOverAt, r.name as riderName, c.id as cityId
           FROM orders o
           LEFT JOIN riders r ON r.id = o.delivery_rider_id
           JOIN cities c ON c.id = o.city_id
           WHERE o.store_id = ? AND o.status NOT IN ('cancelled', 'delivered')
             AND COALESCE(o.delivery_status, '') NOT IN ('PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED')
           ORDER BY o.id DESC LIMIT 50`,
        )
        .all(link.storeId) as {
        id: number;
        number: string;
        name: string;
        area: string;
        pincode: string;
        totalPaise: number;
        createdAt: string;
        riderId: number | null;
        deliveryStatus: string;
        isTest: number;
        handedOverAt: string;
        riderName: string | null;
        cityId: number;
      }[])
    : [];
  const riders = rows[0] ? listDeliveryRiders(rows[0].cityId) : [];
  return (
    <PageMain>
      <h1 className="text-4xl font-extrabold">Rider handover</h1>
      <ErrorBanner message={opsErrorText(query.error)} />
      {query.ok ? <p className="text-xl">{query.ok}</p> : null}
      {!link ? <ErrorBanner message={opsErrorText("no_store")} /> : null}
      {link && !rows.length ? <p className="text-xl">Koi order handover ke liye nahi.</p> : null}
      <div className="grid gap-3">
        {rows.map((row) => (
          <article key={row.id} className="rounded-2xl border-2 border-black bg-white p-4">
            <p className="text-2xl font-extrabold">
              {row.number}
              <TestTag on={row.isTest} />
            </p>
            <p className="text-lg">
              {row.name} · {row.area || row.pincode} · {formatInr(row.totalPaise)}
            </p>
            <p className="text-base">
              {formatWhen(row.createdAt)} · {row.deliveryStatus || "placed"}
              {row.riderName ? ` · ${row.riderName}` : ""}
              {row.handedOverAt ? " · handed over" : ""}
            </p>
            {row.handedOverAt ? null : (
              <form action={handoverOpsAction} className="mt-3 flex flex-wrap gap-2">
                <input type="hidden" name="orderId" value={row.id} />
                <select name="riderId" defaultValue={row.riderId || ""} className="h-16 min-w-48 rounded-2xl border-2 border-black px-3 text-xl" aria-label="Handover rider">
                  {riders.map((rider) => (
                    <option key={rider.id} value={rider.id}>
                      {rider.name}
                    </option>
                  ))}
                </select>
                <button className={tapClass("primary", "h-16 px-4 text-xl")}>Hand over to rider</button>
              </form>
            )}
          </article>
        ))}
      </div>
    </PageMain>
  );
}
