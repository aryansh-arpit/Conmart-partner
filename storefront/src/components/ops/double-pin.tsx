"use client";

import { useState } from "react";
import { useLang } from "@/components/language";
import type { MessageKey } from "@/lib/i18n";
import { tapClass } from "./ui";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "Del"];

export function DoublePin({ submitLabel, submitKey }: { submitLabel?: string; submitKey?: MessageKey }) {
  const { t } = useLang();
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [stage, setStage] = useState<"a" | "b">("a");
  const [local, setLocal] = useState("");
  const value = stage === "a" ? first : second;
  const submitText = submitKey ? t(submitKey) : submitLabel || t("ops_save");

  function press(key: string) {
    const set = stage === "a" ? setFirst : setSecond;
    setLocal("");
    set((current) => {
      if (key === "C") return "";
      if (key === "Del") return current.slice(0, -1);
      return current.length >= 6 ? current : current + key;
    });
  }

  return (
    <div className="space-y-3">
      <input type="hidden" name="pin" value={first} />
      <input type="hidden" name="confirm" value={second} />
      <p className="text-base font-semibold">{stage === "a" ? t("ops_new_pin") : t("ops_pin_again")}</p>
      <p className="flex h-11 items-center justify-center rounded-xl border border-line bg-white text-2xl font-semibold tracking-[0.4em]" aria-live="polite">
        {value ? "●".repeat(value.length) : "PIN"}
      </p>
      {local ? (
        <p role="alert" className="text-base font-medium text-bad">
          {local}
        </p>
      ) : null}
      <div className="grid grid-cols-3 gap-2">
        {KEYS.map((key) => (
          <button key={key} type="button" onClick={() => press(key)} className="h-11 rounded-xl border border-line bg-white text-xl font-semibold">
            {key === "C" ? t("ops_key_clear") : key === "Del" ? t("ops_key_del") : key}
          </button>
        ))}
      </div>
      {stage === "a" ? (
        <button
          type="button"
          className={tapClass("primary", "h-11 w-full")}
          onClick={() => {
            if (!/^\d{4,6}$/.test(first)) {
              setLocal(t("ops_pin_len"));
              return;
            }
            setStage("b");
          }}
        >
          {t("ops_next")}
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={tapClass("ghost", "h-11")} onClick={() => setStage("a")}>
            {t("ops_prev")}
          </button>
          <button
            type="submit"
            className={tapClass("primary", "h-11")}
            onClick={(event) => {
              if (first !== second || !/^\d{4,6}$/.test(second)) {
                event.preventDefault();
                setLocal(t("ops_pin_same"));
              }
            }}
          >
            {submitText}
          </button>
        </div>
      )}
    </div>
  );
}
