import type { Metadata } from "next";
import { StaffLanguage } from "@/components/staff-lang";
import { bootstrap } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Conmart Ops",
  robots: { index: false, follow: false },
};

export default function OpsLayout({ children }: { children: React.ReactNode }) {
  bootstrap();
  return (
    <StaffLanguage area="ops">
      <div className="ops-kiosk min-h-dvh bg-paper text-base text-ink">{children}</div>
    </StaffLanguage>
  );
}
