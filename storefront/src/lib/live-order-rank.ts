import { t, type UiLang } from "./i18n";

export type LiveOrderLite = {
  id: number;
  number: string;
  step: string;
  statusLabel: string;
  etaState: string;
  etaText: string;
  firstItemName: string;
  firstItemImage: string | null;
  moreCount: number;
  placedAt: string;
  trackPath: string;
};

const STEP_RANK: Record<string, number> = {
  placed: 1,
  confirmed: 2,
  packed: 3,
  out_for_delivery: 4,
  delivered: 0,
  cancelled: 0,
};

/** Out for delivery first, then overdue, then the furthest step, then the newest order. */
export function compareLiveUrgency(a: LiveOrderLite, b: LiveOrderLite): number {
  const ofd = Number(b.step === "out_for_delivery") - Number(a.step === "out_for_delivery");
  if (ofd) return ofd;
  const overdue = Number(b.etaState === "overdue") - Number(a.etaState === "overdue");
  if (overdue) return overdue;
  const step = (STEP_RANK[b.step] || 0) - (STEP_RANK[a.step] || 0);
  if (step) return step;
  return b.placedAt.localeCompare(a.placedAt) || b.id - a.id;
}

export function mostUrgentLiveOrder<T extends LiveOrderLite>(orders: T[]): T | null {
  if (!orders.length) return null;
  return [...orders].sort(compareLiveUrgency)[0] || null;
}

export function liveOrderTitle(lang: UiLang, order: Pick<LiveOrderLite, "firstItemName" | "moreCount" | "number">): string {
  const name = order.firstItemName || order.number;
  if (order.moreCount > 0) return `${name} ${t(lang, "more_items", { count: order.moreCount })}`;
  return name;
}

export function liveOrdersBarLabel(lang: UiLang, orders: LiveOrderLite[]): string {
  const urgent = mostUrgentLiveOrder(orders);
  if (!urgent) return "";
  const head = orders.length === 1 ? t(lang, "live_order_one") : t(lang, "live_orders_count", { count: orders.length });
  const title = urgent.firstItemName || urgent.number;
  return `${head} · ${title} · ${urgent.statusLabel}`;
}

const STRIP_STEPS = ["placed", "confirmed", "packed", "out_for_delivery", "delivered"] as const;

export function liveStripTitle(lang: UiLang, orders: LiveOrderLite[]): string {
  if (orders.length > 1) return t(lang, "live_orders_count", { count: orders.length });
  const order = orders[0];
  const name = order?.firstItemName || order?.number || "";
  return t(lang, "live_strip_one", { name });
}

export function liveStripDetail(order: Pick<LiveOrderLite, "statusLabel" | "etaText">): string {
  return order.etaText ? `${order.statusLabel} · ${order.etaText}` : order.statusLabel;
}

export function liveStripProgress(step: string): number {
  const index = STRIP_STEPS.indexOf(step as (typeof STRIP_STEPS)[number]);
  if (index < 0) return 0;
  return index + 1;
}

export function liveStripStatusKey(orders: LiveOrderLite[]): string {
  return orders.map((order) => `${order.id}:${order.step}:${order.statusLabel}:${order.etaState}`).join("|");
}

export function livePillHref(orders: LiveOrderLite[]): string {
  if (orders.length === 1) return orders[0]?.trackPath || "/track";
  return "/track";
}
