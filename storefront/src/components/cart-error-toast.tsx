"use client";

import { useEffect, useState } from "react";
import { CART_ERROR_EVENT } from "@/lib/cart-feedback";

export function CartErrorToast() {
  const [message, setMessage] = useState("");

  useEffect(() => {
    let timer = 0;
    const onError = (event: Event) => {
      const detail = (event as CustomEvent<{ error?: string }>).detail;
      const next = String(detail?.error || "").trim() || "Could not update the cart.";
      setMessage(next);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMessage(""), 4200);
    };
    window.addEventListener(CART_ERROR_EVENT, onError);
    return () => {
      window.removeEventListener(CART_ERROR_EVENT, onError);
      window.clearTimeout(timer);
    };
  }, []);

  if (!message) return null;
  return (
    <div
      role="alert"
      aria-live="assertive"
      data-testid="cart-error-toast"
      className="no-print fixed inset-x-3 z-50 mx-auto max-w-md rounded-2xl border border-coral bg-white px-4 py-3 text-sm font-semibold text-ink shadow-[0_10px_30px_rgba(20,32,28,.16)] bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:inset-x-auto md:left-1/2 md:right-auto md:bottom-6 md:-translate-x-1/2"
    >
      {message}
    </div>
  );
}
