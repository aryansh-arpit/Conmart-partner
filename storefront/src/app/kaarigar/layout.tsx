import type { Metadata } from "next";
import { bootstrap } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Kaarigar portal",
  robots: { index: false, follow: false },
};

export default function KaarigarLayout({ children }: { children: React.ReactNode }) {
  bootstrap();
  return <div className="min-h-dvh bg-[#f6f3ec] text-ink">{children}</div>;
}
