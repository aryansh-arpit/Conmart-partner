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

export function livePillLabel(lang: UiLang, count: number): string {
  if (count <= 0) return "";
  if (count === 1) return t(lang, "live_pill");
  return t(lang, "live_pill_count", { count });
}

export function livePillHref(orders: LiveOrderLite[]): string {
  if (orders.length === 1) return orders[0]?.trackPath || "/track";
  return "/track";
}
