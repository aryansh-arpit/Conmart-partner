import { redirect } from "next/navigation";
import { LanguageSwitch } from "@/components/language";
import { PinLogin } from "@/components/ops/pin-login";
import { tapClass } from "@/components/ops/ui";
import { Tx } from "@/components/language";
import { chooseOpsWarehouseAction } from "@/lib/ops/actions";
import { warehousesForStaff } from "@/lib/ops/catalog";
import { opsErrorText } from "@/lib/ops/errors";
import { listLoginStaff } from "@/lib/ops/pin";
import { currentOps, readOpsPreauth } from "@/lib/ops/session";
import { readStaffLang } from "@/lib/lang-cookie";

export const dynamic = "force-dynamic";

export default async function OpsLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; pick?: string; reason?: string }>;
}) {
  const session = await currentOps();
  if (session) redirect("/ops");
  const lang = await readStaffLang("ops");
  const query = await searchParams;
  if (query.pick === "1") {
    const pre = await readOpsPreauth();
    if (!pre) redirect("/ops/login?error=bad_pin");
    const warehouses = warehousesForStaff(pre.warehouseIds);
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold"><Tx k="ops_pick_wh" /></h1>
          <LanguageSwitch compact />
        </div>
        <p className="text-base"><Tx k="ops_pick_wh_help" /></p>
        {warehouses.map((warehouse) => (
          <form key={warehouse.id} action={chooseOpsWarehouseAction}>
            <input type="hidden" name="warehouseId" value={warehouse.id} />
            <button className={tapClass("primary", "h-14 w-full text-base")}>
              {warehouse.name} · {warehouse.code}
            </button>
          </form>
        ))}
      </main>
    );
  }
  const staff = listLoginStaff();
  const message = opsErrorText(query.reason === "idle" ? "idle" : query.error, lang);
  return (
    <main className="px-4 py-6">
      {staff.length ? (
        <PinLogin staff={staff} error={message} />
      ) : (
        <div className="mx-auto max-w-xl space-y-3">
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-2xl font-semibold"><Tx k="ops_login" /></h1>
            <LanguageSwitch compact />
          </div>
          <p className="text-base"><Tx k="ops_no_staff" /></p>
        </div>
      )}
    </main>
  );
}
