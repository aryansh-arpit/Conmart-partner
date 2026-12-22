import { OrderHooter } from "@/components/order-hooter";
import { StaffLanguage } from "@/components/staff-lang";
import { currentStaff } from "@/lib/auth";
import { bootstrap } from "@/lib/bootstrap";
import { staffCan } from "@/lib/phase23-read";

export const dynamic = "force-dynamic";

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  bootstrap();
  const user = await currentStaff();
  const show = Boolean(user && (staffCan(user, "ops") || staffCan(user, "orders.accept")));
  return (
    <StaffLanguage area="desk">
      {show ? <OrderHooter kind="desk" pollUrl="/api/desk/alerts" openHref="/desk" /> : null}
      {children}
    </StaffLanguage>
  );
}
