import { getSqlite } from "./db";
import { getSetting } from "./settings";
import type { LangMessages } from "./api-errors";
import {
  CANCEL_DISABLED,
  CANCEL_NOT_ALLOWED,
  cancelPreview,
  customerCanCancel as canCancel,
  customerCanOpenCancelSheet,
  keepLateOrder,
  orderIsLate,
  submitCancelRequest,
} from "./order-cancel-flow";

export { CANCEL_DISABLED, CANCEL_NOT_ALLOWED, cancelPreview, customerCanOpenCancelSheet, keepLateOrder, orderIsLate };

export function customerCanCancel(orderId: number): boolean {
  return canCancel(orderId);
}

export function customerCancelOrder(
  orderId: number,
  actor: string,
  reason: string | { reasonCode?: string; reason?: string; reasonText?: string; comment?: string; confirmExchange?: boolean; confirmAddress?: boolean; addressLine?: string; area?: string; landmark?: string; pincode?: string } = "",
):
  | { ok: true; replayed: boolean; cancelled?: boolean; outcome?: string; guidance?: LangMessages; riderFeePaise?: number; walletCreditPaise?: number; codCollectPaise?: number }
  | { ok: false; code: string; messages: LangMessages; status: number } {
  const payload = typeof reason === "string" ? { reason } : reason;
  const result = submitCancelRequest(orderId, actor, payload);
  if (!result.ok) return result;
  return {
    ok: true,
    replayed: result.replayed,
    cancelled: result.cancelled,
    outcome: result.outcome,
    guidance: result.guidance,
    riderFeePaise: result.riderFeePaise,
    walletCreditPaise: result.walletCreditPaise,
    codCollectPaise: result.codCollectPaise,
  };
}

export function cancelSettingOn(): boolean {
  return getSetting("customer_cancel_before_handover") === "true";
}

void getSqlite;
