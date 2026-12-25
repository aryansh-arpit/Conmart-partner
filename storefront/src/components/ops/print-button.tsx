"use client";

export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="no-print inline-flex min-h-12 items-center rounded-xl border-2 border-black bg-white px-4 text-lg font-bold">
      {label}
    </button>
  );
}
