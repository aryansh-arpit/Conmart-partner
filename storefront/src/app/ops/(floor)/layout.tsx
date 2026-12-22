import { IdleLogout } from "@/components/ops/idle-logout";
import { OpsHeader } from "@/components/ops/shell";
import { OrderHooter } from "@/components/order-hooter";
import { requireOps } from "@/lib/ops/session";

export const dynamic = "force-dynamic";

export default async function OpsFloorLayout({ children }: { children: React.ReactNode }) {
  const session = await requireOps();
  return (
    <>
      <OpsHeader session={session} />
      <IdleLogout />
      <OrderHooter kind="warehouse" pollUrl="/api/ops/alerts" openHref={() => "/ops/orders"} />
      {children}
    </>
  );
}
