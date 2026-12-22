import { AdminShell } from "@/components/admin-ui";
import { StaffLanguage } from "@/components/staff-lang";
import { requireStaff } from "@/lib/auth";
import { bootstrap } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  bootstrap();
  const user = await requireStaff();
  return (
    <StaffLanguage area="admin">
      <AdminShell user={user}>{children}</AdminShell>
    </StaffLanguage>
  );
}
