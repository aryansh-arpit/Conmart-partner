"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export function BarcodeWedge({ mode, grnId, transferId }: { mode: "lookup" | "grn" | "transfer"; grnId?: number; transferId?: number }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [note, setNote] = useState("Scanner on. Barcode scan karo.");

  useEffect(() => {
    function focusIfIdle() {
      const active = document.activeElement;
      const input = inputRef.current;
      if (!input) return;
      if (!active || active === document.body || active === input) {
        input.focus({ preventScroll: true });
        return;
      }
      const tag = active.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      input.focus({ preventScroll: true });
    }
    focusIfIdle();
    const timer = window.setInterval(focusIfIdle, 800);
    return () => window.clearInterval(timer);
  }, []);

  async function onScan(code: string) {
    setNote("Dhundh rahe hain…");
    const response = await fetch(`/api/ops/scan?code=${encodeURIComponent(code)}`, { headers: { accept: "application/json" } });
    if (response.status === 401) {
      window.location.href = "/ops/login";
      return;
    }
    const data = (await response.json()) as { ok?: boolean; productId?: number; variantId?: number | null };
    if (!response.ok || !data.ok || !data.productId) {
      setNote("Barcode nahi mila.");
      return;
    }
    if (mode === "lookup") {
      router.push(`/ops/lookup/${data.productId}`);
      return;
    }
    const params = new URLSearchParams();
    params.set("product", String(data.productId));
    if (data.variantId) params.set("variant", String(data.variantId));
    router.push(mode === "transfer" ? `/ops/transfers/${transferId}?${params.toString()}` : `/ops/receive/${grnId}?${params.toString()}`);
    setNote(`Mila. Item ${data.productId}.`);
  }

  return (
    <div className="relative rounded-2xl border-2 border-dashed border-black bg-white px-4 py-3">
      <p className="text-lg font-bold">{note}</p>
      <label className="mt-2 block text-lg font-bold" htmlFor="ops-barcode">
        Barcode
      </label>
      <input
        id="ops-barcode"
        ref={inputRef}
        aria-label="Barcode scanner"
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        className="ops-wedge mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-2xl font-bold"
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          const code = event.currentTarget.value.trim();
          event.currentTarget.value = "";
          if (code) void onScan(code);
        }}
      />
    </div>
  );
}
