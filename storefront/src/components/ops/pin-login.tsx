"use client";

import { useState } from "react";
import { LanguageSwitch, useLang } from "@/components/language";
import { loginOpsAction } from "@/lib/ops/actions";
import { roleLabel, type OpsRole } from "@/lib/ops/roles";
import { tapClass } from "./ui";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "Del"];

export function PinLogin({
  staff,
  error,
}: {
  staff: { code: string; name: string; role: OpsRole }[];
  error: string;
}) {
  const { t, lang } = useLang();
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [localError, setLocalError] = useState("");

  function press(key: string) {
    setLocalError("");
    if (key === "C") {
      setPin("");
      return;
    }
    if (key === "Del") {
      setPin((current) => current.slice(0, -1));
      return;
    }
    setPin((current) => (current.length >= 6 ? current : current + key));
  }

  return (
    <form
      action={loginOpsAction}
      className="mx-auto grid w-full max-w-5xl gap-6 lg:grid-cols-2"
      onSubmit={(event) => {
        if (pin.length < 4) {
          event.preventDefault();
          setLocalError(t("ops_pin_short"));
        }
      }}
    >
      <section className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{t("ops_login")}</h1>
          <LanguageSwitch compact />
        </div>
        <p className="text-base">{t("ops_login_help")}</p>
        {error || localError ? (
          <p role="alert" className="rounded-xl border border-bad bg-[#fff1ee] px-4 py-3 text-base font-medium text-bad">
            {localError || error}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          {staff.map((person) => {
            const selected = person.code === code;
            return (
              <button
                key={person.code}
                type="button"
                aria-pressed={selected}
                onClick={() => setCode(person.code)}
                className={`min-h-14 rounded-xl border px-3 py-2 text-left ${selected ? "border-navy bg-[#e7f3f2]" : "border-line bg-white"}`}
              >
                <span className="block text-base font-medium">{person.name}</span>
                <span className="text-base">
                  {roleLabel(person.role, lang)} · {person.code}
                </span>
              </button>
            );
          })}
        </div>
        <label className="block text-base font-medium">
          {t("ops_staff_code")}
          <input
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            autoComplete="off"
            autoCapitalize="characters"
            placeholder={t("ops_staff_code")}
            className="mt-1 h-14 w-full rounded-xl border border-line bg-white px-4 text-base uppercase"
          />
        </label>
      </section>
      <section className="space-y-3">
        <input type="hidden" name="code" value={code} />
        <input type="hidden" name="pin" value={pin} />
        <p className="flex h-16 items-center justify-center rounded-xl border border-line bg-white text-3xl font-semibold tracking-[0.4em]" aria-live="polite">
          {pin ? "●".repeat(pin.length) : "PIN"}
        </p>
        <div className="grid grid-cols-3 gap-3">
          {KEYS.map((key) => (
            <button key={key} type="button" onClick={() => press(key)} className="h-16 rounded-xl border border-line bg-white text-2xl font-medium">
              {key === "C" ? t("ops_key_clear") : key === "Del" ? t("ops_key_del") : key}
            </button>
          ))}
        </div>
        <button type="submit" className={tapClass("primary", "h-14 w-full text-base")}>
          {t("ops_login_btn")}
        </button>
      </section>
    </form>
  );
}
