/**
 * Storefront analytics for Meta Pixel, GA4, and Google Ads.
 * All three IDs are optional. When every ID is empty, nothing is queued,
 * no pixel function is called, and no external script is described.
 */

export const ANALYTICS_CURRENCY = "INR";

export type AnalyticsIds = {
  metaPixelId: string;
  ga4MeasurementId: string;
  googleAdsId: string;
};

export type AnalyticsItem = {
  id: string;
  name: string;
  category?: string;
  quantity: number;
  /** Unit price in INR rupees. */
  price?: number;
};

export type AnalyticsEvent =
  | { name: "PageView"; path?: string }
  | { name: "Search"; search: string }
  | { name: "ViewContent"; id: string; productName: string; category?: string; value: number }
  | { name: "AddToCart"; id: string; productName: string; category?: string; quantity: number; value: number }
  | { name: "InitiateCheckout"; items: AnalyticsItem[]; value: number }
  | { name: "Purchase"; orderId: string; items: AnalyticsItem[]; value: number };

export type AnalyticsSink = {
  fbq?: (command: "track", event: string, params?: Record<string, unknown>) => void;
  gtag?: (command: "event", eventName: string, params?: Record<string, unknown>) => void;
};

export type AnalyticsScript = {
  id: string;
  src?: string;
  inline?: string;
};

type NamedPayload = { event: string; params?: Record<string, unknown> };

const EMPTY_IDS: AnalyticsIds = { metaPixelId: "", ga4MeasurementId: "", googleAdsId: "" };
const QUEUE_LIMIT = 20;
const queue: AnalyticsEvent[] = [];
let runtimeIds: AnalyticsIds | null = null;

/** Server-rendered ids. Lets a running server activate tags without a client rebuild. */
export function bindAnalyticsIds(ids: AnalyticsIds) {
  runtimeIds = ids;
}

/** Measurement IDs are alphanumeric plus hyphen/underscore. Anything else is treated as unset. */
export function cleanMeasurementId(value: string | undefined | null): string {
  const trimmed = (value || "").trim();
  return /^[A-Za-z0-9_-]{3,64}$/.test(trimmed) ? trimmed : "";
}

export function analyticsIdsFromEnv(env?: Record<string, string | undefined>): AnalyticsIds {
  if (!env && runtimeIds) return runtimeIds;
  // Direct process.env.NEXT_PUBLIC_* reads are what Next inlines into the browser bundle.
  if (!env) {
    return {
      metaPixelId: cleanMeasurementId(process.env.NEXT_PUBLIC_META_PIXEL_ID),
      ga4MeasurementId: cleanMeasurementId(process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID),
      googleAdsId: cleanMeasurementId(process.env.NEXT_PUBLIC_GOOGLE_ADS_ID),
    };
  }
  return {
    metaPixelId: cleanMeasurementId(env.NEXT_PUBLIC_META_PIXEL_ID),
    ga4MeasurementId: cleanMeasurementId(env.NEXT_PUBLIC_GA4_MEASUREMENT_ID),
    googleAdsId: cleanMeasurementId(env.NEXT_PUBLIC_GOOGLE_ADS_ID),
  };
}

export function analyticsActive(ids: AnalyticsIds = analyticsIdsFromEnv()): boolean {
  return Boolean(ids.metaPixelId || ids.ga4MeasurementId || ids.googleAdsId);
}

export function inrFromPaise(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

function compact(params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value == null) continue;
    if (typeof value === "string" && !value.trim()) continue;
    out[key] = value;
  }
  return out;
}

function gaItem(item: AnalyticsItem): Record<string, unknown> {
  return compact({
    item_id: item.id,
    item_name: item.name,
    item_category: item.category || "",
    quantity: item.quantity,
    price: item.price,
  });
}

function metaContents(items: AnalyticsItem[]): { id: string; quantity: number }[] {
  return items.map((item) => ({ id: item.id, quantity: item.quantity }));
}

export function analyticsPayloads(event: AnalyticsEvent): { meta: NamedPayload; google: NamedPayload } {
  switch (event.name) {
    case "PageView":
      return {
        meta: { event: "PageView", params: event.path ? { page_path: event.path } : undefined },
        google: { event: "page_view", params: event.path ? { page_path: event.path } : {} },
      };
    case "Search":
      return {
        meta: { event: "Search", params: { search_string: event.search } },
        google: { event: "search", params: { search_term: event.search } },
      };
    case "ViewContent":
      return {
        meta: {
          event: "ViewContent",
          params: compact({
            content_ids: [event.id],
            content_name: event.productName,
            content_category: event.category || "",
            content_type: "product",
            value: event.value,
            currency: ANALYTICS_CURRENCY,
          }),
        },
        google: {
          event: "view_item",
          params: {
            currency: ANALYTICS_CURRENCY,
            value: event.value,
            items: [gaItem({ id: event.id, name: event.productName, category: event.category, quantity: 1, price: event.value })],
          },
        },
      };
    case "AddToCart":
      return {
        meta: {
          event: "AddToCart",
          params: compact({
            content_ids: [event.id],
            content_name: event.productName,
            content_category: event.category || "",
            content_type: "product",
            contents: [{ id: event.id, quantity: event.quantity }],
            value: event.value,
            currency: ANALYTICS_CURRENCY,
            num_items: event.quantity,
          }),
        },
        google: {
          event: "add_to_cart",
          params: {
            currency: ANALYTICS_CURRENCY,
            value: event.value,
            items: [
              gaItem({
                id: event.id,
                name: event.productName,
                category: event.category,
                quantity: event.quantity,
                price: event.quantity > 0 ? event.value / event.quantity : event.value,
              }),
            ],
          },
        },
      };
    case "InitiateCheckout":
      return {
        meta: {
          event: "InitiateCheckout",
          params: {
            content_ids: event.items.map((item) => item.id),
            contents: metaContents(event.items),
            num_items: event.items.reduce((sum, item) => sum + item.quantity, 0),
            value: event.value,
            currency: ANALYTICS_CURRENCY,
          },
        },
        google: {
          event: "begin_checkout",
          params: {
            currency: ANALYTICS_CURRENCY,
            value: event.value,
            items: event.items.map(gaItem),
          },
        },
      };
    case "Purchase":
      return {
        meta: {
          event: "Purchase",
          params: {
            content_ids: event.items.map((item) => item.id),
            contents: metaContents(event.items),
            num_items: event.items.reduce((sum, item) => sum + item.quantity, 0),
            value: event.value,
            currency: ANALYTICS_CURRENCY,
            order_id: event.orderId,
          },
        },
        google: {
          event: "purchase",
          params: {
            transaction_id: event.orderId,
            currency: ANALYTICS_CURRENCY,
            value: event.value,
            items: event.items.map(gaItem),
          },
        },
      };
  }
}

function emit(event: AnalyticsEvent, ids: AnalyticsIds, sink: AnalyticsSink) {
  const payloads = analyticsPayloads(event);
  if (ids.metaPixelId && sink.fbq) sink.fbq("track", payloads.meta.event, payloads.meta.params);
  if ((ids.ga4MeasurementId || ids.googleAdsId) && sink.gtag) sink.gtag("event", payloads.google.event, payloads.google.params);
}

function ready(ids: AnalyticsIds, sink: AnalyticsSink): boolean {
  const metaOk = !ids.metaPixelId || typeof sink.fbq === "function";
  const googleOk = !(ids.ga4MeasurementId || ids.googleAdsId) || typeof sink.gtag === "function";
  return metaOk && googleOk;
}

type AnalyticsWindow = Window & {
  fbq?: AnalyticsSink["fbq"];
  gtag?: AnalyticsSink["gtag"];
  __cmFlushAnalytics?: () => void;
};

function browserSink(): AnalyticsSink {
  const win = window as AnalyticsWindow;
  return {
    fbq: typeof win.fbq === "function" ? win.fbq.bind(win) : undefined,
    gtag: typeof win.gtag === "function" ? win.gtag.bind(win) : undefined,
  };
}

export function flushAnalytics(ids: AnalyticsIds = analyticsIdsFromEnv(), sink?: AnalyticsSink) {
  if (!analyticsActive(ids) || !queue.length) return;
  const target = sink || (typeof window === "undefined" ? null : browserSink());
  if (!target || !ready(ids, target)) return;
  const batch = queue.splice(0, queue.length);
  for (const event of batch) emit(event, ids, target);
}

export function resetAnalyticsQueue() {
  queue.length = 0;
}

/**
 * Fire one ecommerce event. Empty IDs return before any pixel call.
 * Pass `sink` in tests. In the browser, events wait until fbq/gtag exist.
 */
export function dispatchAnalytics(event: AnalyticsEvent, ids: AnalyticsIds = analyticsIdsFromEnv(), sink?: AnalyticsSink) {
  if (!analyticsActive(ids)) return;
  if (sink) {
    emit(event, ids, sink);
    return;
  }
  if (typeof window === "undefined") return;
  const browser = browserSink();
  if (!ready(ids, browser)) {
    if (queue.length >= QUEUE_LIMIT) queue.shift();
    queue.push(event);
    return;
  }
  emit(event, ids, browser);
}

export function trackPageView(path?: string, ids?: AnalyticsIds) {
  dispatchAnalytics({ name: "PageView", path }, ids);
}

export function trackSearch(search: string, ids?: AnalyticsIds) {
  const term = search.trim();
  if (!term) return;
  dispatchAnalytics({ name: "Search", search: term }, ids);
}

export function trackViewContent(input: { id: string; name: string; category?: string; value: number }, ids?: AnalyticsIds) {
  if (!input.id) return;
  dispatchAnalytics({ name: "ViewContent", id: input.id, productName: input.name, category: input.category, value: input.value }, ids);
}

export function trackAddToCart(input: { id: string; name: string; category?: string; quantity: number; value: number }, ids?: AnalyticsIds) {
  if (!input.id || input.quantity <= 0) return;
  dispatchAnalytics({ name: "AddToCart", id: input.id, productName: input.name, category: input.category, quantity: input.quantity, value: input.value }, ids);
}

export function trackInitiateCheckout(input: { items: AnalyticsItem[]; value: number }, ids?: AnalyticsIds) {
  if (!input.items.length) return;
  dispatchAnalytics({ name: "InitiateCheckout", ...input }, ids);
}

export function trackPurchase(input: { orderId: string; items: AnalyticsItem[]; value: number }, ids?: AnalyticsIds) {
  if (!input.orderId) return;
  dispatchAnalytics({ name: "Purchase", ...input }, ids);
}

export function analyticsScripts(ids: AnalyticsIds): AnalyticsScript[] {
  if (!analyticsActive(ids)) return [];
  const scripts: AnalyticsScript[] = [];
  if (ids.metaPixelId) {
    const pixel = JSON.stringify(ids.metaPixelId);
    scripts.push({
      id: "meta-pixel",
      inline: `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${pixel});window.__cmFlushAnalytics&&window.__cmFlushAnalytics();`,
    });
  }
  if (ids.ga4MeasurementId || ids.googleAdsId) {
    const primary = ids.ga4MeasurementId || ids.googleAdsId;
    const configs = [ids.ga4MeasurementId, ids.googleAdsId].filter(Boolean).map((id) => `gtag('config',${JSON.stringify(id)},{send_page_view:false});`).join("");
    scripts.push({
      id: "google-tag-src",
      src: `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(primary)}`,
    });
    scripts.push({
      id: "google-tag",
      inline: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());${configs}window.__cmFlushAnalytics&&window.__cmFlushAnalytics();`,
    });
  }
  return scripts;
}

export function installAnalyticsFlush(ids: AnalyticsIds) {
  if (typeof window === "undefined" || !analyticsActive(ids)) return;
  (window as AnalyticsWindow).__cmFlushAnalytics = () => flushAnalytics(ids);
}

export const inactiveAnalyticsIds = EMPTY_IDS;
