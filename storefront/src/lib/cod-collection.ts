import { getSqlite, nowIso } from "./db";
import { audit } from "./notify";
import type { LangMessages } from "./api-errors";

export const COD_AMOUNT_REQUIRED: LangMessages = {
  en: "Enter the cash amount collected for this cash-on-delivery order.",
  hi: "इस कैश ऑन डिलीवरी ऑर्डर के लिए ली गई नकद राशि दर्ज करें।",
  hinglish: "Is cash on delivery order ke liye li gayi cash amount daalein.",
};

export const COD_AMOUNT_INVALID: LangMessages = {
  en: "The cash amount must be zero or more, in rupees or paise.",
  hi: "नकद राशि शून्य या उससे अधिक होनी चाहिए।",
  hinglish: "Cash amount zero ya usse zyada hona chahiye.",
};

export type CodCollectInput = {
  collectedPaise?: number | null;
  collectedAmount?: number | null;
};

export type CodCollectResult =
  | { ok: true; collectedPaise: number; mismatch: boolean; expectedPaise: number }
  | { ok: false; code: "COD_AMOUNT_REQUIRED" | "COD_AMOUNT_INVALID"; messages: LangMessages };

function columnReady(): boolean {
  try {
    const rows = getSqlite().pragma("table_info(orders)") as { name: string }[];
    return rows.some((row) => row.name === "cod_collected_paise");
  } catch {
    return false;
  }
}

/** COD due is the order total after wallet payment and any batched delivery-fee adjustment. */
export function codDuePaise(order: { paymentMethod: string; totalPaise: number; walletPaidPaise?: number | null; deliveryFeeFinalPaise?: number | null; deliveryPaise?: number | null }): number {
  if (order.paymentMethod !== "cod") return 0;
  return Math.max(0, order.totalPaise - Math.max(0, order.walletPaidPaise || 0));
}

/** Parse rider-entered cash. collectedPaise wins; collectedAmount is rupees. Missing amount defaults to the order total for older rider apps. */
export function parseCollectedPaise(orderTotalPaise: number, paymentMethod: string, input: CodCollectInput): CodCollectResult {
  if (paymentMethod !== "cod") {
    return { ok: true, collectedPaise: 0, mismatch: false, expectedPaise: 0 };
  }
  const hasPaise = input.collectedPaise != null && String(input.collectedPaise) !== "";
  const hasRupees = input.collectedAmount != null && String(input.collectedAmount) !== "";
  if (!hasPaise && !hasRupees) {
    return { ok: true, collectedPaise: Math.max(0, orderTotalPaise), mismatch: false, expectedPaise: orderTotalPaise };
  }
  let paise = 0;
  if (hasPaise) {
    const raw = Number(input.collectedPaise);
    if (!Number.isFinite(raw) || raw < 0 || !Number.isInteger(raw)) {
      return { ok: false, code: "COD_AMOUNT_INVALID", messages: COD_AMOUNT_INVALID };
    }
    paise = raw;
  } else {
    const rupees = Number(input.collectedAmount);
    if (!Number.isFinite(rupees) || rupees < 0) {
      return { ok: false, code: "COD_AMOUNT_INVALID", messages: COD_AMOUNT_INVALID };
    }
    paise = Math.round(rupees * 100);
  }
  return { ok: true, collectedPaise: paise, mismatch: paise !== orderTotalPaise, expectedPaise: orderTotalPaise };
}

export function recordCodCollection(input: {
  orderId: number;
  riderId: number;
  collectedPaise: number;
  expectedPaise: number;
  actor: string;
}): void {
  if (!columnReady()) return;
  const sqlite = getSqlite();
  const now = nowIso();
  const mismatch = input.collectedPaise !== input.expectedPaise ? 1 : 0;
  sqlite
    .prepare(
      `UPDATE orders SET payment_status = 'collected',
         cod_collected_paise = ?, cod_collected_at = ?, cod_collected_rider_id = ?,
         cod_mismatch = ?, updated_at = ?
       WHERE id = ? AND payment_method = 'cod'`,
    )
    .run(input.collectedPaise, now, input.riderId, mismatch, now, input.orderId);
  try {
    const note = mismatch ? `COD collected ${input.collectedPaise} expected ${input.expectedPaise}` : "COD collected at delivery";
    const existing = sqlite.prepare("SELECT id FROM rider_cod_entries WHERE order_id = ? AND kind = 'collected'").get(input.orderId) as { id: number } | undefined;
    if (existing) {
      sqlite.prepare("UPDATE rider_cod_entries SET rider_id = ?, amount_paise = ?, note = ?, actor = ? WHERE id = ?").run(input.riderId, input.collectedPaise, note, input.actor.slice(0, 80), existing.id);
    } else {
      sqlite
        .prepare(
          `INSERT INTO rider_cod_entries (rider_id, order_id, task_id, kind, amount_paise, note, actor, created_at)
           VALUES (?, ?, NULL, 'collected', ?, ?, ?, ?)`,
        )
        .run(input.riderId, input.orderId, input.collectedPaise, note, input.actor.slice(0, 80), now);
    }
  } catch {
    /* rider_cod_entries is created by phase 2/3 migrations */
  }
  audit(
    null,
    mismatch ? "cod.collect_mismatch" : "cod.collect",
    "order",
    String(input.orderId),
    `rider ${input.riderId} collected ${input.collectedPaise} expected ${input.expectedPaise}`,
  );
}

export function markCodSettled(input: {
  riderId: number;
  amountPaise: number;
  note: string;
  actor: string;
  staffId?: number | null;
}): { ok: true; pendingCashPaise: number } | { ok: false; error: string; code: string } {
  if (input.amountPaise <= 0) return { ok: false, error: "Enter the cash amount deposited.", code: "invalid" };
  const sqlite = getSqlite();
  const entries = sqlite.prepare("SELECT kind, amount_paise as amountPaise FROM rider_cod_entries WHERE rider_id = ?").all(input.riderId) as {
    kind: string;
    amountPaise: number;
  }[];
  const pending = entries.reduce((sum, entry) => sum + (entry.kind === "handover" || entry.kind === "settled" ? -entry.amountPaise : entry.kind === "collected" ? entry.amountPaise : 0), 0);
  if (input.amountPaise > pending) {
    return { ok: false, error: "That amount is more than the cash still pending with this rider.", code: "COD_SETTLE_OVER" };
  }
  const now = nowIso();
  sqlite
    .prepare("INSERT INTO rider_cod_entries (rider_id, order_id, task_id, kind, amount_paise, note, actor, created_at) VALUES (?, NULL, NULL, 'handover', ?, ?, ?, ?)")
    .run(input.riderId, input.amountPaise, input.note.slice(0, 240), input.actor.slice(0, 80), now);
  audit(input.staffId ?? null, "rider.cod_settle", "rider", String(input.riderId), `${input.amountPaise} ${input.note}`.slice(0, 240));
  const after = pending - input.amountPaise;
  if (after === 0) {
    sqlite
      .prepare(
        `UPDATE orders SET payment_status = 'paid', updated_at = ?
         WHERE delivery_rider_id = ? AND payment_method = 'cod' AND payment_status = 'collected'`,
      )
      .run(now, input.riderId);
  }
  return { ok: true, pendingCashPaise: after };
}

export function riderCashRows(cityId = 0) {
  const sqlite = getSqlite();
  const riders = sqlite
    .prepare(
      `SELECT r.id, r.name, r.phone, r.city_id as cityId, c.name as city
       FROM riders r LEFT JOIN cities c ON c.id = r.city_id
       WHERE r.active = 1 AND (? = 0 OR r.city_id = ?) ORDER BY c.name, r.name`,
    )
    .all(cityId, cityId) as { id: number; name: string; phone: string; cityId: number; city: string }[];
  return riders.map((rider) => {
    const entries = sqlite
      .prepare("SELECT id, kind, amount_paise as amountPaise, note, actor, order_id as orderId, created_at as createdAt FROM rider_cod_entries WHERE rider_id = ? ORDER BY id DESC")
      .all(rider.id) as { id: number; kind: string; amountPaise: number; note: string; actor: string; orderId: number | null; createdAt: string }[];
    const collected = entries.filter((entry) => entry.kind === "collected").reduce((sum, entry) => sum + entry.amountPaise, 0);
    const settled = entries.filter((entry) => entry.kind === "handover" || entry.kind === "settled").reduce((sum, entry) => sum + entry.amountPaise, 0);
    const pendingCashPaise = collected - settled;
    const mismatches = sqlite
      .prepare(
        `SELECT o.id, o.number, o.total_paise as expectedPaise, o.total_paise as totalPaise,
                COALESCE(o.cod_collected_paise, 0) as collectedPaise, COALESCE(o.cod_mismatch, 0) as mismatch,
                COALESCE(o.cod_collected_paise, 0) - o.total_paise as differencePaise,
                COALESCE(o.cod_collected_at, o.updated_at) as collectedAt,
                COALESCE(r.name, '') as riderName, o.delivery_rider_id as riderId
         FROM orders o
         LEFT JOIN riders r ON r.id = o.delivery_rider_id
         WHERE o.delivery_rider_id = ? AND o.payment_method = 'cod' AND COALESCE(o.cod_mismatch, 0) = 1
         ORDER BY o.id DESC LIMIT 20`,
      )
      .all(rider.id) as {
      id: number;
      number: string;
      expectedPaise: number;
      totalPaise: number;
      collectedPaise: number;
      mismatch: number;
      differencePaise: number;
      collectedAt: string;
      riderName: string;
      riderId: number | null;
    }[];
    return {
      ...rider,
      collectedPaise: collected,
      settledPaise: settled,
      pendingCashPaise,
      mismatches,
      history: entries.slice(0, 40),
    };
  });
}
