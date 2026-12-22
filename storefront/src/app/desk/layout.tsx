import { StaffLanguage } from "@/components/staff-lang";

export const dynamic = "force-dynamic";

export default function DeskLayout({ children }: { children: React.ReactNode }) {
  return <StaffLanguage area="desk">{children}</StaffLanguage>;
}
