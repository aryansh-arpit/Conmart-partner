"use client";

import { useMemo, useState } from "react";
import { TINT_FAMILIES } from "@/lib/paint-shade-data";
import type { ShadeCard } from "@/lib/paint-shades";

export type SelectedShade = {
  shadeId: number | null;
  shadeCode: string;
  shadeName: string;
  shadeHex: string;
  pricePaise?: number;
};

export function ShadeDot({ hex, size = 16 }: { hex: string; size?: number }) {
  return (
    <span
      className="inline-block shrink-0 rounded-full border border-black/15"
      style={{ width: size, height: size, background: hex || "#E8E6E1" }}
      data-shade-dot={hex || ""}
      aria-hidden
    />
  );
}

export function ShadeLine({ code, name, hex }: { code: string; name: string; hex: string }) {
  if (!code && !name) return null;
  return (
    <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-steel" data-shade-line>
      <ShadeDot hex={hex} size={12} />
      <span>
        Shade: {code} {name}
      </span>
    </p>
  );
}

export function ShadePicker({
  catalog,
  shades,
  selected,
  required,
  onSelect,
  onClear,
}: {
  catalog: string;
  shades: ShadeCard[];
  selected: SelectedShade | null;
  required: boolean;
  onSelect: (shade: SelectedShade) => void;
  onClear?: () => void;
}) {
  const enamel = catalog === "enamel_ready";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [family, setFamily] = useState("All");
  const [customCode, setCustomCode] = useState("");
  const [customName, setCustomName] = useState("");
  const families = enamel ? ["All", ...new Set(shades.map((shade) => shade.family).filter(Boolean))] : ["All", ...TINT_FAMILIES];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shades.filter((shade) => {
      if (family !== "All" && shade.family !== family) return false;
      if (!q) return true;
      return shade.shadeCode.toLowerCase().includes(q) || shade.shadeName.toLowerCase().includes(q);
    });
  }, [shades, query, family]);
  const popular = filtered.filter((shade) => shade.popular);

  const confirmCustom = () => {
    const code = customCode.trim();
    if (!code) return;
    onSelect({ shadeId: null, shadeCode: code.toUpperCase(), shadeName: customName.trim() || code, shadeHex: "" });
    setOpen(false);
  };

  const optionalHint = required ? "No shade selected" : "No shade selected · Default: White (optional)";

  if (enamel) {
    return (
      <div className="mt-4" data-shade-picker="enamel_ready" data-shade-required={required ? "1" : "0"}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-extrabold">Shade</p>
          {!required && selected && onClear ? (
            <button type="button" data-clear-shade onClick={onClear} className="text-sm font-semibold text-navy">
              Clear · Default White
            </button>
          ) : null}
        </div>
        {!selected ? (
          <p className="mt-1 text-sm text-steel" data-shade-optional>
            {required ? "Select a shade" : "Default: White (optional)"}
          </p>
        ) : (
          <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold" data-shade-selected>
            <ShadeDot hex={selected.shadeHex} size={16} />
            {selected.shadeCode} {selected.shadeName}
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          {!required ? (
            <button
              type="button"
              data-shade-chip="default-white"
              data-select-shade
              onClick={() => onClear?.()}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[12px] font-semibold ${!selected ? "border-navy bg-navy text-white" : "border-line bg-white"}`}
            >
              <ShadeDot hex="#F8F8F6" size={14} />
              White (default)
            </button>
          ) : null}
          {shades.map((shade) => {
            const active = selected?.shadeCode === shade.shadeCode;
            return (
              <button
                key={shade.id}
                type="button"
                data-shade-chip={shade.shadeCode}
                onClick={() => onSelect({ shadeId: shade.id, shadeCode: shade.shadeCode, shadeName: shade.shadeName, shadeHex: shade.hex, pricePaise: shade.pricePaise })}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[12px] font-semibold ${active ? "border-navy bg-navy text-white" : "border-line bg-white"}`}
              >
                <ShadeDot hex={shade.hex} size={14} />
                {shade.shadeName}
              </button>
            );
          })}
        </div>
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold text-navy">Enter custom code</summary>
          <div className="mt-2 flex flex-wrap gap-2">
            <input value={customCode} onChange={(event) => setCustomCode(event.target.value)} placeholder="Shade code" className="h-11 flex-1 rounded-lg border border-line px-3" />
            <input value={customName} onChange={(event) => setCustomName(event.target.value)} placeholder="Shade name (optional)" className="h-11 flex-1 rounded-lg border border-line px-3" />
            <button type="button" onClick={confirmCustom} className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white">
              Use code
            </button>
          </div>
        </details>
        {required && !selected ? <p className="mt-2 text-sm font-semibold text-coral-dk">Pehle shade chunein · Select a shade first</p> : null}
      </div>
    );
  }

  return (
    <div className="mt-4" data-shade-picker="asian_paints_tint" data-shade-required={required ? "1" : "0"}>
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-white px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-sm font-extrabold">Shade</span>
          {selected ? (
            <>
              <ShadeDot hex={selected.shadeHex} size={18} />
              <span className="truncate text-sm font-semibold" data-shade-selected>
                {selected.shadeCode} {selected.shadeName}
              </span>
            </>
          ) : (
            <span className="text-sm text-steel" data-shade-optional>
              {optionalHint}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!required && selected && onClear ? (
            <button type="button" data-clear-shade onClick={onClear} className="h-10 rounded-xl px-2 text-sm font-semibold text-navy">
              Back to White
            </button>
          ) : null}
          <button
            type="button"
            data-select-shade
            onClick={() => setOpen(true)}
            className="h-10 shrink-0 rounded-xl border border-navy px-3 text-sm font-extrabold text-navy"
          >
            {selected ? "Change" : "Select Shade"}
          </button>
        </div>
      </div>
      {required && !selected ? <p className="mt-2 text-sm font-semibold text-coral-dk">Pehle shade chunein · Select a shade first</p> : null}
      {!required && !selected ? <p className="mt-2 text-sm text-steel">Add White as-is, or pick a shade if you want a tint.</p> : null}

      {open ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 md:items-center" data-shade-sheet>
          <div className="flex max-h-[88vh] w-full flex-col rounded-t-3xl bg-white md:max-w-lg md:rounded-3xl">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-lg font-extrabold">Select Shade</h2>
              <button type="button" onClick={() => setOpen(false)} className="text-sm font-semibold text-navy">
                Close
              </button>
            </div>
            <div className="space-y-3 overflow-y-auto px-4 py-3">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Shade naam ya code"
                className="h-11 w-full rounded-xl border border-line px-3"
                data-shade-search
              />
              <div className="flex flex-wrap gap-2 pb-1">
                {families.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setFamily(item)}
                    className={`h-9 shrink-0 rounded-full px-3 text-[12px] font-semibold ${family === item ? "bg-navy text-white" : "border border-line bg-white"}`}
                  >
                    {item}
                  </button>
                ))}
              </div>
              {popular.length ? (
                <section>
                  <h3 className="text-sm font-extrabold">Popular shades</h3>
                  <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {popular.map((shade) => (
                      <ShadeSwatch key={`pop-${shade.id}`} shade={shade} active={selected?.shadeCode === shade.shadeCode} onPick={() => { onSelect({ shadeId: shade.id, shadeCode: shade.shadeCode, shadeName: shade.shadeName, shadeHex: shade.hex, pricePaise: shade.pricePaise }); setOpen(false); }} />
                    ))}
                  </div>
                </section>
              ) : null}
              <section>
                <h3 className="text-sm font-extrabold">All shades</h3>
                <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {filtered.map((shade) => (
                    <ShadeSwatch key={shade.id} shade={shade} active={selected?.shadeCode === shade.shadeCode} onPick={() => { onSelect({ shadeId: shade.id, shadeCode: shade.shadeCode, shadeName: shade.shadeName, shadeHex: shade.hex, pricePaise: shade.pricePaise }); setOpen(false); }} />
                  ))}
                </div>
              </section>
              <section className="rounded-2xl border border-line p-3">
                <h3 className="text-sm font-extrabold">Enter Shade Code</h3>
                <div className="mt-2 grid gap-2">
                  <input value={customCode} onChange={(event) => setCustomCode(event.target.value)} placeholder="Exact shade code" className="h-11 rounded-lg border border-line px-3" data-custom-shade-code />
                  <input value={customName} onChange={(event) => setCustomName(event.target.value)} placeholder="Shade name (optional)" className="h-11 rounded-lg border border-line px-3" />
                  <button type="button" onClick={confirmCustom} className="h-11 rounded-lg bg-navy text-sm font-semibold text-white">
                    Confirm shade code
                  </button>
                </div>
              </section>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ShadeSwatch({ shade, active, onPick }: { shade: ShadeCard; active: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      data-shade-swatch={shade.shadeCode}
      className={`rounded-xl border p-2 text-left ${active ? "border-navy ring-2 ring-navy/20" : "border-line"}`}
    >
      <span className="block h-10 w-full rounded-lg border border-black/10" style={{ background: shade.hex || "#EEE" }} />
      <span className="mt-1 block truncate text-[11px] font-semibold">{shade.shadeName}</span>
      <span className="block text-[10.5px] text-steel">{shade.shadeCode}</span>
    </button>
  );
}
