import { StaffLanguage } from "@/components/staff-lang";

export default function AdminLoginLayout({ children }: { children: React.ReactNode }) {
  return <StaffLanguage area="admin">{children}</StaffLanguage>;
}
