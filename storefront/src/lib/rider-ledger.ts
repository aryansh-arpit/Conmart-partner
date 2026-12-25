import { getSqlite, nowIso } from "./db";
import { cashInHand } from "./phase23";
import { incentiveForDeliveries, type IncentiveRule } from "./phase23";
import type { LangMessages } from "./api-errors";

export const PAYOUT_DUPLICATE: LangMessages = {
  en: "That payout was already recorded.",
  hi: "वह भुगतान पहले ही दर्ज हो चुका है।",
  hinglish: "Woh payout pehle hi record ho chuka hai.",
};

export const PAYOUT_BOUNDS: LangMessages = {
  en: "Enter a payout amount within the rider's due balance.",
  hi: "राइडर के बकाया के भीतर भुगतान राशि दर्ज करें।",
  hinglish: "Rider ke due balance ke andar payout amount daalo.",
};

export function snapshotIncentiveOnDelivery(orderId: number, riderId: number) {
  const sqlite = getSqlite();
  const existing = sqlite.prepare("SELECT id FROM rider_incentive_snapshots WHERE order_id = ?").get(orderId);
  if (existing) return;
  const rider = sqlite.prepare("SELECT id, city_id as cityId, COALESCE(base_rate_paise, 0) as baseRate FROM riders WHERE id = ?").get(riderId) as
    | { id: number; cityId: number; baseRate: number }
    | undefined;
  if (!rider) return;
  const rules = sqlite
    .prepare("SELECT kind, enabled, threshold, amount_paise as amountPaise, per_unit as perUnit, peak_start as peakStart, peak_end as peakEnd FROM rider_incentive_rules WHERE city_id = ?")
    .all(rider.cityId) as IncentiveRule[];
  const deliveries = sqlite
    .prepare(
      `SELECT COALESCE(o.assignment_distance_km, 0) as km,
              COALESCE((SELECT MAX(created_at) FROM order_events WHERE order_id = o.id AND status IN ('DELIVERED','delivered')), o.updated_at) as at
       FROM orders o WHERE o.id = ?`,
    )
    .all(orderId) as { km: number; at: string }[];
  const earned = incentiveForDeliveries({
    basePaise: rider.baseRate,
    deliveries,
    rules: rules.map((rule) => ({ ...rule, enabled: Boolean(rule.enabled), perUnit: Boolean(rule.perUnit) })),
  });
  sqlite
    .prepare(
      `INSERT INTO rider_incentive_snapshots (rider_id, order_id, base_rate_paise, rules_json, earned_paise, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(riderId, orderId, rider.baseRate, JSON.stringify(rules), earned.total, nowIso());
}

export function riderLedger(riderId: number) {
  const sqlite = getSqlite();
  const collections = sqlite
    .prepare("SELECT id, order_id as orderId, kind, amount_paise as amountPaise, note, created_at as createdAt FROM rider_cod_entries WHERE rider_id = ? AND kind = 'collected' ORDER BY id DESC")
    .all(riderId) as { id: number; orderId: number | null; kind: string; amountPaise: number; note: string; createdAt: string }[];
  const deposits = sqlite
    .prepare("SELECT id, order_id as orderId, kind, amount_paise as amountPaise, note, created_at as createdAt FROM rider_cod_entries WHERE rider_id = ? AND kind IN ('handover', 'settled') ORDER BY id DESC")
    .all(riderId) as { id: number; orderId: number | null; kind: string; amountPaise: number; note: string; createdAt: string }[];
  const payouts = sqlite
    .prepare("SELECT id, amount_paise as amountPaise, note, created_at as createdAt, COALESCE(idempotency_key, '') as idempotencyKey FROM partner_payouts WHERE rider_id = ? ORDER BY id DESC")
    .all(riderId) as { id: number; amountPaise: number; note: string; createdAt: string; idempotencyKey: string }[];
  const snapshots = sqlite
    .prepare("SELECT order_id as orderId, base_rate_paise as baseRatePaise, earned_paise as earnedPaise, created_at as createdAt FROM rider_incentive_snapshots WHERE rider_id = ? ORDER BY id DESC")
    .all(riderId) as { orderId: number; baseRatePaise: number; earnedPaise: number; createdAt: string }[];
  const entries = sqlite.prepare("SELECT kind, amount_paise as amountPaise FROM rider_cod_entries WHERE rider_id = ?").all(riderId) as { kind: string; amountPaise: number }[];
  let earnedPaise = snapshots.reduce((sum, row) => sum + row.earnedPaise, 0);
  if (!snapshots.length) {
    const rider = sqlite.prepare("SELECT city_id as cityId, COALESCE(base_rate_paise, 0) as baseRate FROM riders WHERE id = ?").get(riderId) as { cityId: number; baseRate: number } | undefined;
    if (rider) {
      const deliveries = sqlite
        .prepare(
          `SELECT COALESCE(o.assignment_distance_km, 0) as km,
                  COALESCE((SELECT MAX(created_at) FROM order_events WHERE order_id = o.id AND status IN ('DELIVERED','delivered')), o.updated_at) as at
           FROM orders o WHERE o.delivery_rider_id = ? AND o.status = 'delivered' AND COALESCE(o.is_test,0)=0`,
        )
        .all(riderId) as { km: number; at: string }[];
      const rules = sqlite
        .prepare("SELECT kind, enabled, threshold, amount_paise as amountPaise, per_unit as perUnit, peak_start as peakStart, peak_end as peakEnd FROM rider_incentive_rules WHERE city_id = ?")
        .all(rider.cityId) as IncentiveRule[];
      earnedPaise = incentiveForDeliveries({
        basePaise: rider.baseRate,
        deliveries,
        rules: rules.map((rule) => ({ ...rule, enabled: Boolean(rule.enabled), perUnit: Boolean(rule.perUnit) })),
      }).total;
    }
  }
  const paidPaise = payouts.reduce((sum, row) => sum + row.amountPaise, 0);
  return {
    collections,
    deposits,
    payouts,
    earnings: snapshots,
    totals: {
      collectedPaise: collections.reduce((sum, row) => sum + row.amountPaise, 0),
      depositedPaise: deposits.reduce((sum, row) => sum + row.amountPaise, 0),
      pendingCashPaise: cashInHand(entries),
      earnedPaise,
      paidPaise,
      duePaise: Math.max(0, earnedPaise - paidPaise),
    },
  };
}

export function recordRiderPayout(input: {
  riderId: number;
  amountPaise: number;
  note?: string;
  actor: string;
  idempotencyKey: string;
}): { ok: true; payoutId: number; duplicate?: boolean } | { ok: false; code: string; messages: LangMessages } {
  const key = input.idempotencyKey.trim().slice(0, 80);
  if (!key) return { ok: false, code: "PAYOUT_BOUNDS", messages: PAYOUT_BOUNDS };
  const sqlite = getSqlite();
  const existing = sqlite.prepare("SELECT id FROM partner_payouts WHERE idempotency_key = ?").get(key) as { id: number } | undefined;
  if (existing) return { ok: false, code: "PAYOUT_DUPLICATE", messages: PAYOUT_DUPLICATE };
  const ledger = riderLedger(input.riderId);
  const amount = Math.round(input.amountPaise);
  if (amount <= 0 || amount > ledger.totals.duePaise) return { ok: false, code: "PAYOUT_BOUNDS", messages: PAYOUT_BOUNDS };
  try {
    const inserted = sqlite
      .prepare("INSERT INTO partner_payouts (rider_id, amount_paise, note, actor, created_at, idempotency_key) VALUES (?, ?, ?, ?, ?, ?)")
      .run(input.riderId, amount, (input.note || "").slice(0, 240), input.actor.slice(0, 80), nowIso(), key);
    return { ok: true, payoutId: Number(inserted.lastInsertRowid) };
  } catch {
    return { ok: false, code: "PAYOUT_DUPLICATE", messages: PAYOUT_DUPLICATE };
  }
}
