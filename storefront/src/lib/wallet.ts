import { getSqlite, nowIso } from "./db";
import { getSetting } from "./settings";
import type { LangMessages } from "./api-errors";

export const WALLET_REASONS = ["refund", "order_payment", "admin_adjust", "reversal", "late_delivery_fee_refund"] as const;
export type WalletReason = (typeof WALLET_REASONS)[number];
export type WalletType = "credit" | "debit";

export const WALLET_DISABLED: LangMessages = {
  en: "Conmart Wallet is switched off.",
  hi: "कॉनमार्ट वॉलेट अभी बंद है।",
  hinglish: "Conmart Wallet abhi band hai.",
};

export const WALLET_LOGIN_REQUIRED: LangMessages = {
  en: "Log in to use Conmart Wallet.",
  hi: "कॉनमार्ट वॉलेट इस्तेमाल करने के लिए लॉगिन करें।",
  hinglish: "Conmart Wallet use karne ke liye login karein.",
};

export const WALLET_INSUFFICIENT: LangMessages = {
  en: "Wallet balance is not enough for that amount.",
  hi: "उस राशि के लिए वॉलेट बैलेंस पर्याप्त नहीं है।",
  hinglish: "Us amount ke liye wallet balance kaafi nahi hai.",
};

export const WALLET_AMOUNT_INVALID: LangMessages = {
  en: "Enter a wallet amount of zero or more.",
  hi: "शून्य या उससे अधिक वॉलेट राशि दर्ज करें।",
  hinglish: "Zero ya usse zyada wallet amount daalein.",
};

export const WALLET_ADJUST_REASON: LangMessages = {
  en: "Add a reason for this wallet adjustment.",
  hi: "इस वॉलेट समायोजन का कारण लिखें।",
  hinglish: "Is wallet adjustment ka reason likhein.",
};

export type WalletLedgerRow = {
  id: number;
  customerId: number;
  type: WalletType;
  amountPaise: number;
  reason: WalletReason;
  orderId: number | null;
  refundId: number | null;
  returnId: number | null;
  note: string;
  createdBy: number | null;
  idempotencyKey: string;
  createdAt: string;
  balanceAfter: number;
};

export type WalletView = {
  customerId: number;
  balancePaise: number;
  enabled: boolean;
  ledger: WalletLedgerRow[];
  page: number;
  pageSize: number;
  total: number;
};

function tableReady(): boolean {
  try {
    const row = getSqlite().prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'wallet_accounts'").get() as { name: string } | undefined;
    return Boolean(row);
  } catch {
    return false;
  }
}

function inWalletTx<T>(fn: () => T): T {
  const sqlite = getSqlite();
  if (sqlite.inTransaction) return fn();
  return sqlite.transaction(fn).immediate();
}

export function walletEnabled(): boolean {
  return getSetting("wallet_enabled") !== "false";
}

export function ensureWalletAccount(customerId: number): void {
  if (!tableReady() || !customerId) return;
  const sqlite = getSqlite();
  sqlite
    .prepare("INSERT OR IGNORE INTO wallet_accounts (customer_id, balance_paise, updated_at) VALUES (?, 0, ?)")
    .run(customerId, nowIso());
}

export function walletBalancePaise(customerId: number | null | undefined): number {
  if (!customerId || !tableReady()) return 0;
  ensureWalletAccount(customerId);
  const row = getSqlite().prepare("SELECT balance_paise as balance FROM wallet_accounts WHERE customer_id = ?").get(customerId) as { balance: number } | undefined;
  return Math.max(0, row?.balance || 0);
}

export function ledgerBalancePaise(customerId: number): number {
  if (!tableReady()) return 0;
  const row = getSqlite()
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN type = 'credit' THEN amount_paise ELSE -amount_paise END), 0) as balance
       FROM wallet_ledger WHERE customer_id = ?`,
    )
    .get(customerId) as { balance: number };
  return row.balance;
}

function mapLedger(row: {
  id: number;
  customerId: number;
  type: string;
  amountPaise: number;
  reason: string;
  orderId: number | null;
  refundId: number | null;
  returnId: number | null;
  note: string;
  createdBy: number | null;
  idempotencyKey: string;
  createdAt: string;
  balanceAfter: number;
}): WalletLedgerRow {
  return {
    ...row,
    type: row.type === "debit" ? "debit" : "credit",
    reason: (WALLET_REASONS as readonly string[]).includes(row.reason) ? (row.reason as WalletReason) : "admin_adjust",
  };
}

export function listWalletLedger(customerId: number, page = 1, pageSize = 20): { rows: WalletLedgerRow[]; total: number; page: number; pageSize: number } {
  const size = Math.min(100, Math.max(1, Math.floor(pageSize) || 20));
  const current = Math.max(1, Math.floor(page) || 1);
  if (!tableReady()) return { rows: [], total: 0, page: current, pageSize: size };
  const sqlite = getSqlite();
  const total = (sqlite.prepare("SELECT COUNT(*) as n FROM wallet_ledger WHERE customer_id = ?").get(customerId) as { n: number }).n;
  const rows = sqlite
    .prepare(
      `SELECT id, customer_id as customerId, type, amount_paise as amountPaise, reason, order_id as orderId, refund_id as refundId,
              return_id as returnId, note, created_by as createdBy, idempotency_key as idempotencyKey, created_at as createdAt, balance_after as balanceAfter
       FROM wallet_ledger WHERE customer_id = ? ORDER BY id DESC LIMIT ? OFFSET ?`,
    )
    .all(customerId, size, (current - 1) * size) as Parameters<typeof mapLedger>[0][];
  return { rows: rows.map(mapLedger), total, page: current, pageSize: size };
}

export function walletView(customerId: number, page = 1, pageSize = 20): WalletView {
  const listed = listWalletLedger(customerId, page, pageSize);
  return {
    customerId,
    balancePaise: walletBalancePaise(customerId),
    enabled: walletEnabled(),
    ledger: listed.rows,
    page: listed.page,
    pageSize: listed.pageSize,
    total: listed.total,
  };
}

function existingByKey(key: string): WalletLedgerRow | undefined {
  const row = getSqlite()
    .prepare(
      `SELECT id, customer_id as customerId, type, amount_paise as amountPaise, reason, order_id as orderId, refund_id as refundId,
              return_id as returnId, note, created_by as createdBy, idempotency_key as idempotencyKey, created_at as createdAt, balance_after as balanceAfter
       FROM wallet_ledger WHERE idempotency_key = ?`,
    )
    .get(key) as Parameters<typeof mapLedger>[0] | undefined;
  return row ? mapLedger(row) : undefined;
}

export function postWalletEntry(input: {
  customerId: number;
  type: WalletType;
  amountPaise: number;
  reason: WalletReason;
  orderId?: number | null;
  refundId?: number | null;
  returnId?: number | null;
  note?: string;
  createdBy?: number | null;
  idempotencyKey: string;
}): { ok: true; replayed: boolean; ledgerId: number; balancePaise: number } | { ok: false; code: string; messages: LangMessages; status: number } {
  const key = input.idempotencyKey.trim().slice(0, 120);
  if (!key) return { ok: false, code: "WALLET_KEY_REQUIRED", messages: { en: "Send an idempotency key.", hi: "आइडेम्पोटेंसी कुंजी भेजें।", hinglish: "Idempotency key bhejein." }, status: 400 };
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    return { ok: false, code: "WALLET_AMOUNT_INVALID", messages: WALLET_AMOUNT_INVALID, status: 400 };
  }
  if (!input.customerId) return { ok: false, code: "WALLET_LOGIN_REQUIRED", messages: WALLET_LOGIN_REQUIRED, status: 401 };
  if (!tableReady()) return { ok: false, code: "WALLET_DISABLED", messages: WALLET_DISABLED, status: 409 };
  return inWalletTx(() => {
    const replay = existingByKey(key);
    if (replay) {
      if (replay.customerId !== input.customerId) {
        return { ok: false as const, code: "WALLET_KEY_CONFLICT", messages: { en: "That idempotency key was already used.", hi: "यह आइडेम्पोटेंसी कुंजी पहले ही उपयोग हो चुकी है।", hinglish: "Yeh idempotency key pehle use ho chuki hai." }, status: 409 };
      }
      return { ok: true as const, replayed: true, ledgerId: replay.id, balancePaise: walletBalancePaise(input.customerId) };
    }
    ensureWalletAccount(input.customerId);
    const sqlite = getSqlite();
    const account = sqlite.prepare("SELECT balance_paise as balance FROM wallet_accounts WHERE customer_id = ?").get(input.customerId) as { balance: number };
    const current = account?.balance || 0;
    const next = input.type === "credit" ? current + input.amountPaise : current - input.amountPaise;
    if (next < 0) return { ok: false as const, code: "WALLET_INSUFFICIENT", messages: WALLET_INSUFFICIENT, status: 409 };
    const now = nowIso();
    sqlite.prepare("UPDATE wallet_accounts SET balance_paise = ?, updated_at = ? WHERE customer_id = ?").run(next, now, input.customerId);
    const inserted = sqlite
      .prepare(
        `INSERT INTO wallet_ledger (customer_id, type, amount_paise, reason, order_id, refund_id, return_id, note, created_by, idempotency_key, created_at, balance_after)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.customerId,
        input.type,
        input.amountPaise,
        input.reason,
        input.orderId ?? null,
        input.refundId ?? null,
        input.returnId ?? null,
        (input.note || "").slice(0, 240),
        input.createdBy ?? null,
        key,
        now,
        next,
      );
    const derived = ledgerBalancePaise(input.customerId);
    if (derived !== next) throw new Error("Wallet ledger is out of balance.");
    return { ok: true as const, replayed: false, ledgerId: Number(inserted.lastInsertRowid), balancePaise: next };
  });
}

export function quoteWalletApply(input: {
  customerId?: number | null;
  totalPaise: number;
  useWallet?: boolean;
  walletAmountPaise?: number | null;
  isTest?: boolean;
}): { ok: true; walletPaidPaise: number; duePaise: number; balancePaise: number } | { ok: false; code: string; messages: LangMessages; status: number } {
  const total = Math.max(0, Math.floor(input.totalPaise) || 0);
  const balance = walletBalancePaise(input.customerId);
  const wantsAmount = input.walletAmountPaise != null && String(input.walletAmountPaise) !== "";
  const wantsUse = Boolean(input.useWallet) || wantsAmount;
  if (!wantsUse) return { ok: true, walletPaidPaise: 0, duePaise: total, balancePaise: balance };
  if (!walletEnabled()) return { ok: false, code: "WALLET_DISABLED", messages: WALLET_DISABLED, status: 409 };
  if (!input.customerId) return { ok: false, code: "WALLET_LOGIN_REQUIRED", messages: WALLET_LOGIN_REQUIRED, status: 401 };
  if (input.isTest) return { ok: true, walletPaidPaise: 0, duePaise: total, balancePaise: 0 };
  let requested = wantsAmount ? Math.floor(Number(input.walletAmountPaise)) : Math.min(balance, total);
  if (!Number.isFinite(requested) || requested < 0 || (wantsAmount && !Number.isInteger(Number(input.walletAmountPaise)))) {
    return { ok: false, code: "WALLET_AMOUNT_INVALID", messages: WALLET_AMOUNT_INVALID, status: 400 };
  }
  if (requested > balance) return { ok: false, code: "WALLET_INSUFFICIENT", messages: WALLET_INSUFFICIENT, status: 409 };
  const walletPaidPaise = Math.min(requested, total, balance);
  return { ok: true, walletPaidPaise, duePaise: Math.max(0, total - walletPaidPaise), balancePaise: balance };
}

export function debitWalletForOrder(input: {
  customerId: number;
  orderId: number;
  amountPaise: number;
  isTest?: boolean;
}): { ok: true; replayed: boolean } | { ok: false; code: string; messages: LangMessages; status: number } {
  if (input.amountPaise <= 0) return { ok: true, replayed: false };
  if (input.isTest) return { ok: true, replayed: false };
  const posted = postWalletEntry({
    customerId: input.customerId,
    type: "debit",
    amountPaise: input.amountPaise,
    reason: "order_payment",
    orderId: input.orderId,
    note: `Order payment ${input.orderId}`,
    idempotencyKey: `order-payment-${input.orderId}`,
  });
  if (!posted.ok) return posted;
  return { ok: true, replayed: posted.replayed };
}

export function creditWalletRefund(input: {
  customerId: number;
  orderId: number;
  refundId: number;
  amountPaise: number;
  idempotencyKey: string;
  note?: string;
  createdBy?: number | null;
  isTest?: boolean;
  returnId?: number | null;
}): { ok: true; replayed: boolean; balancePaise: number } | { ok: false; code: string; messages: LangMessages; status: number } {
  if (input.amountPaise <= 0 || input.isTest) return { ok: true, replayed: false, balancePaise: walletBalancePaise(input.customerId) };
  const posted = postWalletEntry({
    customerId: input.customerId,
    type: "credit",
    amountPaise: input.amountPaise,
    reason: "refund",
    orderId: input.orderId,
    refundId: input.refundId,
    returnId: input.returnId ?? null,
    note: input.note || "Refund credited to Conmart Wallet",
    createdBy: input.createdBy ?? null,
    idempotencyKey: `refund-${input.idempotencyKey}`.slice(0, 120),
  });
  if (!posted.ok) return posted;
  return { ok: true, replayed: posted.replayed, balancePaise: posted.balancePaise };
}

export function reverseWalletOrderPayment(orderId: number): { ok: true; reversedPaise: number; replayed: boolean } | { ok: false; error: string } {
  if (!tableReady()) return { ok: true, reversedPaise: 0, replayed: false };
  const sqlite = getSqlite();
  const cols = new Set((sqlite.pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
  const walletCol = cols.has("wallet_paid_paise") ? "COALESCE(wallet_paid_paise, 0)" : "0";
  const order = sqlite
    .prepare(`SELECT id, customer_id as customerId, ${walletCol} as walletPaidPaise, COALESCE(is_test, 0) as isTest FROM orders WHERE id = ?`)
    .get(orderId) as { id: number; customerId: number | null; walletPaidPaise: number; isTest: number } | undefined;
  if (!order) return { ok: false, error: "Order not found." };
  if (!order.customerId || order.walletPaidPaise <= 0 || order.isTest) return { ok: true, reversedPaise: 0, replayed: false };
  const posted = postWalletEntry({
    customerId: order.customerId,
    type: "credit",
    amountPaise: order.walletPaidPaise,
    reason: "reversal",
    orderId,
    note: "Order cancelled before handover; wallet payment reversed",
    idempotencyKey: `order-reversal-${orderId}`,
  });
  if (!posted.ok) return { ok: false, error: posted.messages.en };
  return { ok: true, reversedPaise: order.walletPaidPaise, replayed: posted.replayed };
}

export function adminAdjustWallet(input: {
  customerId: number;
  type: WalletType;
  amountPaise: number;
  reason: string;
  staffId: number;
  idempotencyKey: string;
}): { ok: true; replayed: boolean; balancePaise: number; ledgerId: number } | { ok: false; code: string; messages: LangMessages; status: number } {
  const reason = input.reason.trim();
  if (!reason) return { ok: false, code: "WALLET_ADJUST_REASON", messages: WALLET_ADJUST_REASON, status: 400 };
  if (input.type !== "credit" && input.type !== "debit") {
    return { ok: false, code: "invalid", messages: { en: "Adjustment must be credit or debit.", hi: "समायोजन क्रेडिट या डेबिट होना चाहिए।", hinglish: "Adjustment credit ya debit hona chahiye." }, status: 400 };
  }
  const posted = postWalletEntry({
    customerId: input.customerId,
    type: input.type,
    amountPaise: input.amountPaise,
    reason: "admin_adjust",
    note: reason.slice(0, 240),
    createdBy: input.staffId,
    idempotencyKey: input.idempotencyKey,
  });
  if (!posted.ok) return posted;
  return { ok: true, replayed: posted.replayed, balancePaise: posted.balancePaise, ledgerId: posted.ledgerId };
}

export function walletPaidFromOrder(orderId: number): number {
  try {
    const cols = new Set((getSqlite().pragma("table_info(orders)") as { name: string }[]).map((row) => row.name));
    if (!cols.has("wallet_paid_paise")) return 0;
    const row = getSqlite().prepare("SELECT COALESCE(wallet_paid_paise, 0) as walletPaidPaise FROM orders WHERE id = ?").get(orderId) as { walletPaidPaise: number } | undefined;
    return Math.max(0, row?.walletPaidPaise || 0);
  } catch {
    return 0;
  }
}

export function cashDuePaise(order: { paymentMethod: string; totalPaise: number; walletPaidPaise?: number | null }): number {
  if (order.paymentMethod !== "cod") return 0;
  return Math.max(0, order.totalPaise - Math.max(0, order.walletPaidPaise || 0));
}
