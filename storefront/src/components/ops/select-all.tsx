"use client";

import { useLang } from "@/components/language";

/** Toggles every checkbox with the given name inside the closest form. */
export function SelectAll({ name, label }: { name: string; label?: string }) {
  const { t } = useLang();
  return (
    <button
      type="button"
      className="inline-flex min-h-11 items-center rounded-xl border border-line bg-white px-4 text-base font-medium"
      onClick={(event) => {
        const form = event.currentTarget.closest("form");
        if (!form) return;
        const boxes = [...form.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]:not(:disabled)`)];
        const next = boxes.some((box) => !box.checked);
        for (const box of boxes) box.checked = next;
      }}
    >
      {label || t("ops_select_all")}
    </button>
  );
}
