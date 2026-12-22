"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useLang } from "@/components/language";

export function BarcodeWedge({ mode, grnId, transferId }: { mode: "lookup" | "grn" | "transfer"; grnId?: number; transferId?: number }) {
  const { t } = useLang();
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [note, setNote] = useState<"on" | "looking" | "miss" | { found: number }>("on");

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
    setNote("looking");
    const response = await fetch(`/api/ops/scan?code=${encodeURIComponent(code)}`, { headers: { accept: "application/json" } });
    if (response.status === 401) {
      window.location.href = "/ops/login";
      return;
    }
    const data = (await response.json()) as { ok?: boolean; productId?: number; variantId?: number | null };
    if (!response.ok || !data.ok || !data.productId) {
      setNote("miss");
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
    setNote({ found: data.productId });
  }

  const noteText =
    note === "on" ? t("ops_scanner_on") : note === "looking" ? t("ops_looking") : note === "miss" ? t("ops_barcode_miss") : t("ops_found", { id: note.found });

  return (
    <div className="relative rounded-xl border border-dashed border-line bg-white px-4 py-3">
      <p className="text-base font-medium">{noteText}</p>
      <label className="mt-2 block text-base font-medium" htmlFor="ops-barcode">
        {t("ops_barcode")}
      </label>
      <input
        id="ops-barcode"
        ref={inputRef}
        aria-label={t("ops_barcode")}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        className="ops-wedge mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium"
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
