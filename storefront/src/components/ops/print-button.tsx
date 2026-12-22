"use client";

import { useLang } from "@/components/language";
import type { MessageKey } from "@/lib/i18n";

export function PrintButton({
  label,
  k,
  vars,
}: {
  label?: string;
  k?: MessageKey;
  vars?: Record<string, string | number>;
}) {
  const { t } = useLang();
  const text = k ? t(k, vars) : label || t("ops_print");
  return (
    <button type="button" onClick={() => window.print()} className="no-print inline-flex min-h-11 items-center rounded-xl border border-line bg-white px-4 text-base font-medium">
      {text}
    </button>
  );
}
