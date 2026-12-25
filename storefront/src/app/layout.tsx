import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Pwa } from "@/components/pwa";
import { HOME_DESCRIPTION, HOME_TITLE, SITE_ORIGIN } from "@/lib/seo";
import "./globals.css";

const inter = localFont({ src: "./fonts/Inter-Variable.ttf", variable: "--font-inter", display: "swap" });
const hindi = localFont({ src: "./fonts/NotoSansDevanagari-Variable.ttf", weight: "500", variable: "--font-devanagari", display: "swap", preload: false });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: { default: HOME_TITLE, template: "%s · Conmart" },
  description: HOME_DESCRIPTION,
  applicationName: "Conmart",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Conmart", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/apple-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0F6B68",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${hindi.variable}`}>
      <body className="min-h-dvh font-sans antialiased">
        {children}
        <Pwa />
      </body>
    </html>
  );
}
