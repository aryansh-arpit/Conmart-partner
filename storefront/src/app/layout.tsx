import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { Barlow_Condensed } from "next/font/google";
import { Pwa } from "@/components/pwa";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const display = Barlow_Condensed({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-display" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_BASE_URL || "https://conmart.in"),
  title: { default: "Conmart — materials in 60 minutes", template: "%s · Conmart" },
  description: "Construction materials delivered in about 60 minutes. Cement, steel, sand, bricks, tiles, plumbing, electrical and paint. Lucknow first.",
  applicationName: "Conmart",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Conmart", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/apple-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#10233f",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${display.variable}`}>
      <body className="min-h-dvh font-sans antialiased">
        {children}
        <Pwa />
      </body>
    </html>
  );
}
