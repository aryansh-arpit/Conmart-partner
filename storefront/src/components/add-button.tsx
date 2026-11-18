"use client";

import { useTransition } from "react";
import { addToCart } from "@/lib/actions/store";

export function AddButton({ variantId, label, className }: { variantId: number; label: string; className?: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className={className || "h-11 w-full rounded-xl bg-navy text-sm font-semibold text-white disabled:opacity-60"}
      onClick={() => start(async () => { await addToCart(variantId); })}
    >
      {pending ? "…" : label}
    </button>
  );
}
