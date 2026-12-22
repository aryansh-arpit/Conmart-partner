"use client";

import { useEffect, useRef, useState } from "react";
import { useLang } from "@/components/language";
import type { MessageKey } from "@/lib/i18n";

type Line = {
  id: number;
  pickListId: number;
  locationCode: string;
  productName: string;
  variantName: string;
  sku: string;
  unit: string;
  qtyRequired: number;
  variantId: number;
  productId: number;
};

type Reason = { code: string; label: string };

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "Del"];

const SHORT_KEY: Record<string, MessageKey> = {
  not_found: "ops_short_not_found",
  damaged: "ops_short_damaged",
  less_qty: "ops_short_less",
  other: "ops_short_other",
};

export function PickScanner({ line, reasons, action }: { line: Line; reasons: Reason[]; action: (formData: FormData) => void | Promise<void> }) {
  const { t } = useLang();
  const binRef = useRef<HTMLInputElement>(null);
  const itemRef = useRef<HTMLInputElement>(null);
  const [bin, setBin] = useState("");
  const [item, setItem] = useState("");
  const [itemOk, setItemOk] = useState<boolean | null>(null);
  const [manual, setManual] = useState(false);
  const [qty, setQty] = useState(String(line.qtyRequired));
  const [reason, setReason] = useState("");
  const [note, setNote] = useState<"checking" | "ok" | "bad" | "net" | "">("");

  const binOk = bin ? bin.toUpperCase() === line.locationCode.toUpperCase() : null;
  const qtyNum = Number(qty) || 0;
  const short = qtyNum < line.qtyRequired;

  useEffect(() => {
    const target = !bin ? binRef.current : !item ? itemRef.current : null;
    target?.focus({ preventScroll: true });
  }, [bin, item]);

  async function checkItem(code: string) {
    setItem(code);
    setItemOk(null);
    setNote("checking");
    try {
      const response = await fetch(`/api/ops/scan?code=${encodeURIComponent(code)}`, { headers: { accept: "application/json" } });
      if (response.status === 401) {
        window.location.href = "/ops/login";
        return;
      }
      const data = (await response.json()) as { ok?: boolean; productId?: number; variantId?: number | null };
      const match = Boolean(data.ok && (data.variantId === line.variantId || (data.variantId == null && data.productId === line.productId)));
      setItemOk(match);
      setNote(match ? "ok" : "bad");
      if (!match) setItem("");
    } catch {
      setNote("net");
      setItem("");
    }
  }

  function press(key: string) {
    setQty((current) => {
      if (key === "C") return "0";
      if (key === "Del") return current.length <= 1 ? "0" : current.slice(0, -1);
      const next = current === "0" ? key : `${current}${key}`.slice(0, 5);
      return Number(next) > line.qtyRequired ? String(line.qtyRequired) : next;
    });
  }

  const ready = qtyNum > 0 && (manual || (bin && itemOk)) && (!short || reason);
  const noteText = note === "checking" ? t("ops_checking_item") : note === "ok" ? t("ops_item_ok") : note === "bad" ? t("ops_item_bad") : note === "net" ? t("ops_no_net") : "";

  return (
    <form action={action} className="space-y-3 rounded-xl border border-line bg-white p-3">
      <input type="hidden" name="lineId" value={line.id} />
      <input type="hidden" name="pickListId" value={line.pickListId} />
      <input type="hidden" name="binCode" value={bin} />
      <input type="hidden" name="scanCode" value={itemOk ? item : ""} />
      <input type="hidden" name="manual" value={manual ? "1" : "0"} />
      <input type="hidden" name="qty" value={qtyNum} />
      <input type="hidden" name="shortReason" value={short ? reason : ""} />
      <div className="grid grid-cols-[auto_1fr] items-center gap-3">
        <div className="rounded-xl bg-navy px-4 py-3 text-center text-white">
          <p className="text-base font-medium leading-none">{t("ops_bin")}</p>
          <p className="text-4xl font-semibold leading-tight">{line.locationCode || "?"}</p>
        </div>
        <div>
          <p className="text-xl font-semibold leading-tight">{line.productName}</p>
          <p className="text-base">
            {line.sku || line.variantName} · {t("ops_pick_qty", { n: line.qtyRequired })} {line.unit}
          </p>
        </div>
      </div>
      {!line.locationCode ? <p className="text-base font-medium text-bad">{t("ops_no_sys_bin")}</p> : null}

      <label className="block text-base font-medium">
        {t("ops_scan_bin")} {binOk === true ? "✓" : binOk === false ? `· ${t("ops_other_bin")}` : ""}
        <input
          ref={binRef}
          aria-label={t("ops_scan_bin")}
          defaultValue=""
          autoCapitalize="characters"
          autoComplete="off"
          className="ops-wedge mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium uppercase"
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            setBin(event.currentTarget.value.trim().toUpperCase());
          }}
          onBlur={(event) => {
            if (event.currentTarget.value.trim()) setBin(event.currentTarget.value.trim().toUpperCase());
          }}
        />
      </label>
      <label className="block text-base font-medium">
        {t("ops_scan_item")} {itemOk === true ? "✓" : ""}
        <input
          ref={itemRef}
          aria-label={t("ops_scan_item")}
          autoComplete="off"
          autoCapitalize="off"
          className="ops-wedge mt-1 h-11 w-full rounded-xl border border-line px-4 text-base font-medium"
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            const code = event.currentTarget.value.trim();
            if (code) void checkItem(code);
          }}
        />
      </label>
      {noteText ? <p className={`text-base font-medium ${itemOk === false ? "text-bad" : ""}`}>{noteText}</p> : null}
      <label className="flex min-h-11 items-center gap-3 text-base font-medium">
        <input type="checkbox" checked={manual} onChange={(event) => setManual(event.target.checked)} className="h-7 w-7" />
        {t("ops_hand_ok")}
      </label>

      <div>
        <p className="text-base font-medium">{t("ops_how_many")}</p>
        <p className="text-4xl font-semibold">
          {qtyNum} <span className="text-xl">/ {line.qtyRequired}</span>
        </p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {KEYS.map((key) => (
            <button key={key} type="button" onClick={() => press(key)} className="h-11 rounded-xl border border-line bg-white text-xl font-semibold">
              {key === "C" ? t("ops_key_clear") : key === "Del" ? t("ops_key_del") : key}
            </button>
          ))}
        </div>
      </div>
      {short ? (
        <fieldset className="space-y-2">
          <legend className="text-base font-medium">{t("ops_why_short")}</legend>
          <div className="grid grid-cols-2 gap-2">
            {reasons.map((item) => (
              <button
                key={item.code}
                type="button"
                aria-pressed={reason === item.code}
                onClick={() => setReason(item.code)}
                className={`min-h-11 rounded-xl border px-2 text-base font-medium ${reason === item.code ? "border-navy bg-[#e7f3f2]" : "border-line bg-white"}`}
              >
                {SHORT_KEY[item.code] ? t(SHORT_KEY[item.code]) : item.label}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      <button disabled={!ready} className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-navy bg-navy text-base font-medium text-white disabled:opacity-40">
        {short ? t("ops_short_confirm") : t("ops_pick_confirm")}
      </button>
    </form>
  );
}
