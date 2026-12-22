"use client";

import { useState } from "react";
import { useLang } from "@/components/language";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "Del"];
const FIELDS = [
  { key: "received", label: "ops_good", name: "qtyReceived" },
  { key: "damaged", label: "ops_damage", name: "qtyDamaged" },
  { key: "short", label: "ops_short", name: "qtyShort" },
] as const;

type Field = (typeof FIELDS)[number]["key"];

export function QtyPad() {
  const { t } = useLang();
  const [field, setField] = useState<Field>("received");
  const [qty, setQty] = useState({ received: "0", damaged: "0", short: "0" });

  function press(key: string) {
    setQty((prev) => {
      const current = prev[field];
      let next = current;
      if (key === "C") next = "0";
      else if (key === "Del") next = current.length <= 1 ? "0" : current.slice(0, -1);
      else next = current === "0" ? key : `${current}${key}`.slice(0, 6);
      return { ...prev, [field]: next };
    });
  }

  return (
    <div className="space-y-2">
      {FIELDS.map((item) => (
        <input key={item.name} type="hidden" name={item.name} value={qty[item.key]} />
      ))}
      <div className="grid grid-cols-3 gap-2">
        {FIELDS.map((item) => {
          const selected = field === item.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={selected}
              onClick={() => setField(item.key)}
              className={`min-h-11 rounded-xl border px-2 py-1 ${selected ? "border-navy bg-[#e7f3f2]" : "border-line bg-white"}`}
            >
              <span className="block text-base font-medium leading-tight">{t(item.label)}</span>
              <span className="block text-2xl font-semibold leading-none">{qty[item.key]}</span>
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {KEYS.map((key) => (
          <button key={key} type="button" onClick={() => press(key)} className="h-11 rounded-xl border border-line bg-white text-xl font-semibold">
            {key === "C" ? t("ops_key_clear") : key === "Del" ? t("ops_key_del") : key}
          </button>
        ))}
      </div>
    </div>
  );
}
