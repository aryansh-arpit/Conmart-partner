import type { Metadata } from "next";
import { bootstrap } from "@/lib/bootstrap";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Conmart Ops",
  robots: { index: false, follow: false },
};

export default function OpsLayout({ children }: { children: React.ReactNode }) {
  bootstrap();
  return <div className="ops-kiosk min-h-dvh bg-[#fffdf8] text-lg text-[#141414]">{children}</div>;
}
