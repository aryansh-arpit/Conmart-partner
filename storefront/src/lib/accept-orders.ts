import { getSetting } from "./settings";
import { ORDERS_CLOSED_MESSAGE } from "./orders-closed";

export { ORDERS_CLOSED_MESSAGE };

export function acceptOrdersLockedOff(): boolean {
  const value = (process.env.ACCEPT_ORDERS || "").trim().toLowerCase();
  return value === "false" || value === "0" || value === "off";
}

/** Orders stay closed unless an admin turns the store setting on, and ACCEPT_ORDERS=false always wins. */
export function ordersAccepted(): boolean {
  if (acceptOrdersLockedOff()) return false;
  return getSetting("accept_orders") === "true";
}
