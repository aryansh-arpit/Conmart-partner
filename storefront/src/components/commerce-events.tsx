"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  analyticsActive,
  analyticsIdsFromEnv,
  inrFromPaise,
  trackInitiateCheckout,
  trackPurchase,
  trackSearch,
  trackViewContent,
  type AnalyticsItem,
} from "@/lib/analytics";
import { captureLandingIntent, recordCategoryView, recordProductView, recordSearch, type ViewedProduct } from "@/lib/intent";

export function IntentCapture() {
  const pathname = usePathname();
  useEffect(() => {
    captureLandingIntent(window.location.search);
  }, [pathname]);
  return null;
}

export function ProductSignals({ product }: { product: Omit<ViewedProduct, "at"> }) {
  const id = product.id;
  useEffect(() => {
    recordProductView(product);
    trackViewContent({
      id: String(product.id),
      name: product.name,
      category: product.categoryName,
      value: inrFromPaise(product.pricePaise),
    });
    // Record once per opened product. Variant price edits should not refire the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return null;
}

export function SearchSignals({ query }: { query: string }) {
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) return;
    recordSearch(term);
    trackSearch(term);
  }, [query]);
  return null;
}

export function CategorySignals({ slug, name, query }: { slug: string; name: string; query?: string }) {
  useEffect(() => {
    if (!slug) return;
    recordCategoryView({ slug, name });
  }, [slug, name]);
  useEffect(() => {
    const term = (query || "").trim();
    if (term.length < 2) return;
    recordSearch(term);
    trackSearch(term);
  }, [query]);
  return null;
}

export function CheckoutSignals({ items, valuePaise }: { items: { id: string; name: string; quantity: number; pricePaise: number; category?: string }[]; valuePaise: number }) {
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current || !items.length) return;
    fired.current = true;
    const payload: AnalyticsItem[] = items.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      quantity: item.quantity,
      price: inrFromPaise(item.pricePaise),
    }));
    trackInitiateCheckout({ items: payload, value: inrFromPaise(valuePaise) });
  }, [items, valuePaise]);
  return null;
}

export function PurchaseSignals({
  orderId,
  items,
  valuePaise,
  fire = true,
}: {
  orderId: string;
  items: { id: string; name: string; quantity: number; pricePaise: number }[];
  valuePaise: number;
  fire?: boolean;
}) {
  useEffect(() => {
    if (!fire || !orderId || !analyticsActive(analyticsIdsFromEnv())) return;
    const key = `cm_purchase_${orderId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      /* still fire once for this mount */
    }
    trackPurchase({
      orderId,
      value: inrFromPaise(valuePaise),
      items: items.map((item) => ({
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        price: inrFromPaise(item.pricePaise),
      })),
    });
  }, [orderId, items, valuePaise]);
  return null;
}
