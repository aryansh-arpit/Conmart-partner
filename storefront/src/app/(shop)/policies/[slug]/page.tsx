import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContactEmailBlock } from "@/components/contact-emails";
import { cityProfile, shippingPolicyLead } from "@/lib/city-ui";
import { bootstrap } from "@/lib/bootstrap";
import { getSqlite } from "@/lib/db";
import { loadCms } from "@/lib/phase23-read";
import { resolveCms } from "@/lib/phase23";
import { lookupPin } from "@/lib/read";
import { readPin } from "@/lib/auth";

const PAGES: Record<string, { title: string; body: string[] }> = {
  privacy: {
    title: "Privacy policy",
    body: [
      "Draft for Arpit Agarwal to review. This is placeholder text, not a finished legal policy.",
      "Conmart collects the name, mobile number, email, delivery address, GSTIN and order details you type at checkout or login. Phone OTP and, when configured, Google sign-in are used only to open your account.",
      "We use that information to deliver material, send order updates, issue GST invoices, and stop fraud. We do not sell personal information.",
      "Cookies, analytics, and retargeting: if measurement is switched on, Conmart may load a Meta Pixel and Google tags (Google Analytics 4 and Google Ads) to count visits and measure product views, searches, add-to-cart, checkout, and purchases. Those tags are used to understand which materials people look at and to show Conmart ads on Meta and Google. They stay off unless NEXT_PUBLIC_META_PIXEL_ID, NEXT_PUBLIC_GA4_MEASUREMENT_ID, or NEXT_PUBLIC_GOOGLE_ADS_ID is set, and they do not run when those values are empty. A note of your recent searches and products you opened is kept in this browser only so the homepage can show Recently Viewed and Recommended for You. That note is not sent to a Conmart account. You can clear it by clearing this site's local storage, and you can block the advertising tags in your browser.",
      "Payment card data, when online payment is switched on, is handled by Razorpay. Conmart stores the payment reference, not the card number.",
      "Staff can see customer and order records in the admin desk. Access is limited by role.",
      "To review or delete an account, write to the store using the phone number in the footer. Arpit should replace this page with counsel-approved text before launch.",
    ],
  },
  terms: {
    title: "Terms of use",
    body: [
      "Draft for Arpit Agarwal to review. This is placeholder text, not a finished legal policy.",
      "Conmart sells construction materials for delivery inside the pincodes we mark as open. Lucknow is the live city. Other cities stay listed but closed until we enable them.",
      "Prices on the product page include GST. The checkout total is calculated again on the server from the current price, stock, delivery fee and coupon. A price in the browser is not the price we charge.",
      "Custom fabrication uses default rates that are not confirmed. Those orders are estimates or quote requests, made to order, and are not part of the pincode delivery aim. Fitting is extra.",
      "Cash on delivery is available. Online payment appears only when Razorpay is configured.",
      "Arpit should replace this page with counsel-approved terms before launch.",
    ],
  },
  refunds: {
    title: "Refunds and returns",
    body: [
      "Draft for Arpit Agarwal to review. This is placeholder text, not a finished legal policy.",
      "Damaged, wrong, or short-delivered material can be reported the same day with photos. We will replace the item or refund the affected amount after the store checks it.",
      "Opened cement, paint, adhesives and cut-to-size material may not be returnable once the seal is broken, unless we sent the wrong product.",
      "Custom-made frames, doors, grills, gates, windows and shutters are made to the size you confirm. They are not returned for a change of mind after production starts.",
      "Any refund is credited to your Conmart Wallet. Refunds are not sent back to a bank, card, or UPI. You can use the wallet balance on a later order. Wallet money cannot be withdrawn.",
      "Arpit should replace the windows and exceptions on this page before launch.",
    ],
  },
  shipping: {
    title: "Shipping and delivery",
    body: [
      "Draft for Arpit Agarwal to review. This is placeholder text, not a finished legal policy.",
      shippingPolicyLead("{city}"),
      "The ETA is an aim, not a guarantee, and can move if the site is hard to reach, the order is very heavy, or the store is outside 7:00 to 21:00.",
      "A delivery fee is calculated from the city slab, distance and weight. A delivery charge applies to every order. The fee is recomputed at checkout.",
      "Custom fabrication is not part of the pincode delivery aim. Lead time is agreed on the quote.",
      "Kanpur, Gurgaon, Ayodhya and Gorakhpur stay closed until the city desk enables them. Arpit should confirm the ETA bands before launch. A delivery charge applies to every order.",
    ],
  },
  about: {
    title: "About Conmart",
    body: [
      "Conmart delivers construction materials to the site. Lucknow is the live city. Other cities stay listed until the desk opens them.",
      "Prices include GST. The checkout total is calculated again on the server.",
    ],
  },
  contact: {
    title: "Contact",
    body: [
      "Call or WhatsApp the store number in the footer for delivery, billing, and account questions.",
      "For a GST invoice correction, share the order number and the GSTIN that should be on the bill.",
    ],
  },
};

export function policyPaths(): string[] {
  return Object.keys(PAGES).map((slug) => `/policies/${slug}`);
}

function policyFallback(slug: string, cityName: string): { title: string; body: string[] } | undefined {
  const fallback = PAGES[slug];
  if (!fallback) return undefined;
  if (slug !== "shipping") return fallback;
  return {
    ...fallback,
    body: fallback.body.map((paragraph, index) => (index === 1 ? shippingPolicyLead(cityName) : paragraph)),
  };
}

async function liveCityName(): Promise<string> {
  bootstrap();
  try {
    const pinRaw = await readPin();
    if (pinRaw) {
      const pin = lookupPin(pinRaw);
      if (pin.status === "ok" || pin.status === "soon") return pin.cityName;
    }
  } catch {
    // Rendering outside a request has no cookie jar.
  }
  const live = getSqlite().prepare("SELECT slug, name FROM cities WHERE enabled = 1 ORDER BY id LIMIT 1").get() as { slug: string; name: string } | undefined;
  if (live?.name) return live.name;
  return cityProfile(live?.slug || "lucknow").name;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const slug = (await params).slug;
  const fallback = policyFallback(slug, await liveCityName());
  const resolved = resolveCms(loadCms(slug), fallback || { title: "Policy", body: [] });
  return { title: resolved.seoTitle, description: resolved.description || "Draft policy for Arpit Agarwal to review." };
}

export default async function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug;
  const fallback = policyFallback(slug, await liveCityName());
  if (!fallback) notFound();
  const page = resolveCms(loadCms(slug), fallback);
  return (
    <article className="mx-auto max-w-2xl space-y-3">
      {page.fromDb ? null : <p className="text-xs font-semibold uppercase tracking-wide text-bad">Draft — Arpit to review</p>}
      <h1 className="display text-4xl text-navy">{page.title}</h1>
      {slug === "contact" ? <ContactEmailBlock /> : null}
      {page.paragraphs.map((paragraph) => <p key={paragraph.slice(0, 48)} className="text-sm leading-6">{paragraph}</p>)}
    </article>
  );
}
