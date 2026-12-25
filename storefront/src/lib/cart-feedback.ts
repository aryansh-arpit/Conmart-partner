export const CART_ERROR_EVENT = "conmart:cart-error";

export function reportCartError(error: string | null | undefined): void {
  if (typeof window === "undefined") return;
  const message = String(error || "").trim() || "Could not update the cart.";
  window.dispatchEvent(new CustomEvent(CART_ERROR_EVENT, { detail: { error: message } }));
}
