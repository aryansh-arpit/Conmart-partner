"use client";

import { useState } from "react";

export function CopyOrderId({ value, copyLabel, copiedLabel }: { value: string; copyLabel: string; copiedLabel: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="ml-2 inline-flex h-8 items-center rounded-full border border-line px-2 text-[11px] font-semibold text-steel"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? copiedLabel : copyLabel}
    </button>
  );
}
