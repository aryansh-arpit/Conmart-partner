"use client";

import { useState } from "react";
import { tapClass } from "./ui";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "Del"];

export function DoublePin({ submitLabel }: { submitLabel: string }) {
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [stage, setStage] = useState<"a" | "b">("a");
  const [local, setLocal] = useState("");
  const value = stage === "a" ? first : second;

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
      <p className="text-xl font-extrabold">{stage === "a" ? "Naya PIN" : "PIN dobara daalo"}</p>
      <p className="flex h-14 items-center justify-center rounded-2xl border-2 border-black bg-white text-3xl font-extrabold tracking-[0.4em]" aria-live="polite">
        {value ? "●".repeat(value.length) : "PIN"}
      </p>
      {local ? (
        <p role="alert" className="text-xl font-bold text-[#9d2c1a]">
          {local}
        </p>
      ) : null}
      <div className="grid grid-cols-3 gap-2">
        {KEYS.map((key) => (
          <button key={key} type="button" onClick={() => press(key)} className="h-14 rounded-2xl border-2 border-black bg-white text-2xl font-extrabold">
            {key}
          </button>
        ))}
      </div>
      {stage === "a" ? (
        <button
          type="button"
          className={tapClass("primary", "h-14 w-full")}
          onClick={() => {
            if (!/^\d{4,6}$/.test(first)) {
              setLocal("PIN 4 se 6 digit.");
              return;
            }
            setStage("b");
          }}
        >
          Aage
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={tapClass("ghost", "h-14")} onClick={() => setStage("a")}>
            Peeche
          </button>
          <button
            type="submit"
            className={tapClass("primary", "h-14")}
            onClick={(event) => {
              if (first !== second || !/^\d{4,6}$/.test(second)) {
                event.preventDefault();
                setLocal("Dono PIN same hone chahiye.");
              }
            }}
          >
            {submitLabel}
          </button>
        </div>
      )}
    </div>
  );
}
