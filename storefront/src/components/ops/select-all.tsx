"use client";

/** Toggles every checkbox with the given name inside the closest form. */
export function SelectAll({ name, label = "Sab chuno" }: { name: string; label?: string }) {
  return (
    <button
      type="button"
      className="inline-flex min-h-14 items-center rounded-2xl border-2 border-black bg-white px-4 text-xl font-bold"
      onClick={(event) => {
        const form = event.currentTarget.closest("form");
        if (!form) return;
        const boxes = [...form.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]:not(:disabled)`)];
        const next = boxes.some((box) => !box.checked);
        for (const box of boxes) box.checked = next;
      }}
    >
      {label}
    </button>
  );
}
