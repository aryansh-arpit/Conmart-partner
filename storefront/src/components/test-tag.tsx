export function TestTag({ on }: { on?: boolean | number | null }) {
  if (!on) return null;
  return (
    <span className="ml-2 inline-flex items-center rounded bg-[#9d2c1a] px-1.5 py-0.5 align-middle text-[11px] font-extrabold tracking-wide text-white">
      TEST
    </span>
  );
}
