import { AdminShell } from "@/components/admin-ui";
import { requireStaff } from "@/lib/auth";
import { bootstrap } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  bootstrap();
  const user = await requireStaff();
  return <AdminShell user={user}>{children}</AdminShell>;
}
