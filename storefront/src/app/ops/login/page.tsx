import { redirect } from "next/navigation";
import { PinLogin } from "@/components/ops/pin-login";
import { tapClass } from "@/components/ops/ui";
import { chooseOpsWarehouseAction } from "@/lib/ops/actions";
import { warehousesForStaff } from "@/lib/ops/catalog";
import { opsErrorText } from "@/lib/ops/errors";
import { listLoginStaff } from "@/lib/ops/pin";
import { currentOps, readOpsPreauth } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function OpsLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; pick?: string; reason?: string }>;
}) {
  const session = await currentOps();
  if (session) redirect("/ops");
  const query = await searchParams;
  if (query.pick === "1") {
    const pre = await readOpsPreauth();
    if (!pre) redirect("/ops/login?error=bad_pin");
    const warehouses = warehousesForStaff(pre.warehouseIds);
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6">
        <h1 className="text-4xl font-extrabold">Warehouse chuno</h1>
        <p className="text-xl">Is shift ka warehouse.</p>
        {warehouses.map((warehouse) => (
          <form key={warehouse.id} action={chooseOpsWarehouseAction}>
            <input type="hidden" name="warehouseId" value={warehouse.id} />
            <button className={tapClass("primary", "h-16 w-full text-2xl")}>
              {warehouse.name} · {warehouse.code}
            </button>
          </form>
        ))}
      </main>
    );
  }
  const staff = listLoginStaff();
  const message = opsErrorText(query.reason === "idle" ? "idle" : query.error);
  return (
    <main className="px-4 py-6">
      {staff.length ? (
        <PinLogin staff={staff} error={message} />
      ) : (
        <div className="mx-auto max-w-xl space-y-3">
          <h1 className="text-4xl font-extrabold">Ops login</h1>
          <p className="text-xl">Abhi koi staff nahi hai. Demo ke liye storefront folder mein `npm run seed:ops` chalao.</p>
        </div>
      )}
    </main>
  );
}
