"use client";

import { useState } from "react";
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
          setLocalError("4 digit PIN daalo.");
        }
      }}
    >
      <section className="space-y-3">
        <h1 className="text-4xl font-extrabold tracking-tight">Ops login</h1>
        <p className="text-xl">Naam chuno, PIN daalo.</p>
        {error || localError ? (
          <p role="alert" className="rounded-2xl border-2 border-[#9d2c1a] bg-[#fff1ee] px-4 py-3 text-xl font-bold text-[#9d2c1a]">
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
                className={`min-h-14 rounded-2xl border-2 px-3 py-2 text-left ${selected ? "border-[#0c3d3b] bg-[#e7f3f2]" : "border-black bg-white"}`}
              >
                <span className="block text-xl font-bold">{person.name}</span>
                <span className="text-lg">
                  {roleLabel(person.role)} · {person.code}
                </span>
              </button>
            );
          })}
        </div>
        <label className="block text-lg font-bold">
          Staff code
          <input
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            autoComplete="off"
            autoCapitalize="characters"
            placeholder="Staff code"
            className="mt-1 h-14 w-full rounded-2xl border-2 border-black bg-white px-4 text-2xl font-bold uppercase"
          />
        </label>
      </section>
      <section className="space-y-3">
        <input type="hidden" name="code" value={code} />
        <input type="hidden" name="pin" value={pin} />
        <p className="flex h-16 items-center justify-center rounded-2xl border-2 border-black bg-white text-4xl font-extrabold tracking-[0.4em]" aria-live="polite">
          {pin ? "●".repeat(pin.length) : "PIN"}
        </p>
        <div className="grid grid-cols-3 gap-3">
          {KEYS.map((key) => (
            <button key={key} type="button" onClick={() => press(key)} className="h-16 rounded-2xl border-2 border-black bg-white text-3xl font-extrabold">
              {key}
            </button>
          ))}
        </div>
        <button type="submit" className={tapClass("primary", "h-16 w-full text-2xl")}>
          Login
        </button>
      </section>
    </form>
  );
}
