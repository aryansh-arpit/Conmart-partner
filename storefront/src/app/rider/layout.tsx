import { StaffLanguage } from "@/components/staff-lang";

export const dynamic = "force-dynamic";

export default function RiderLayout({ children }: { children: React.ReactNode }) {
  return <StaffLanguage area="rider">{children}</StaffLanguage>;
}
