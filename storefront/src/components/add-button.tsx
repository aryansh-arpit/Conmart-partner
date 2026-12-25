"use client";

import { useTransition } from "react";
import { addToCart } from "@/lib/actions/store";
import { reportCartError } from "@/lib/cart-feedback";

export function AddButton({ variantId, label, className }: { variantId: number; label: string; className?: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className={className || "h-11 w-full rounded-xl bg-navy text-sm font-semibold text-white disabled:opacity-60"}
      onClick={() => start(async () => {
        const result = await addToCart(variantId);
        if (!result.ok) reportCartError(result.error);
      })}
    >
      {pending ? "…" : label}
    </button>
  );
}
