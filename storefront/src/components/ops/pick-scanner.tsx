"use client";

import { useEffect, useRef, useState } from "react";

type Line = {
  id: number;
  pickListId: number;
  locationCode: string;
  productName: string;
  variantName: string;
  sku: string;
  unit: string;
  qtyRequired: number;
  variantId: number;
  productId: number;
};

type Reason = { code: string; label: string };

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "Del"];

export function PickScanner({ line, reasons, action }: { line: Line; reasons: Reason[]; action: (formData: FormData) => void | Promise<void> }) {
  const binRef = useRef<HTMLInputElement>(null);
  const itemRef = useRef<HTMLInputElement>(null);
  const [bin, setBin] = useState("");
  const [item, setItem] = useState("");
  const [itemOk, setItemOk] = useState<boolean | null>(null);
  const [manual, setManual] = useState(false);
  const [qty, setQty] = useState(String(line.qtyRequired));
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");

  const binOk = bin ? bin.toUpperCase() === line.locationCode.toUpperCase() : null;
  const qtyNum = Number(qty) || 0;
  const short = qtyNum < line.qtyRequired;

  useEffect(() => {
    const target = !bin ? binRef.current : !item ? itemRef.current : null;
    target?.focus({ preventScroll: true });
  }, [bin, item]);

  async function checkItem(code: string) {
    setItem(code);
    setItemOk(null);
    setNote("Item check ho raha hai…");
    try {
      const response = await fetch(`/api/ops/scan?code=${encodeURIComponent(code)}`, { headers: { accept: "application/json" } });
      if (response.status === 401) {
        window.location.href = "/ops/login";
        return;
      }
      const data = (await response.json()) as { ok?: boolean; productId?: number; variantId?: number | null };
      const match = Boolean(data.ok && (data.variantId === line.variantId || (data.variantId == null && data.productId === line.productId)));
      setItemOk(match);
      setNote(match ? "Sahi item." : "Galat item. Dobara scan karo.");
      if (!match) setItem("");
    } catch {
      setNote("Network nahi mila. Dobara scan karo.");
      setItem("");
    }
  }

  function press(key: string) {
    setQty((current) => {
      if (key === "C") return "0";
      if (key === "Del") return current.length <= 1 ? "0" : current.slice(0, -1);
      const next = current === "0" ? key : `${current}${key}`.slice(0, 5);
      return Number(next) > line.qtyRequired ? String(line.qtyRequired) : next;
    });
  }

  const ready = qtyNum > 0 && (manual || (bin && itemOk)) && (!short || reason);

  return (
    <form action={action} className="space-y-3 rounded-2xl border-2 border-black bg-white p-3">
      <input type="hidden" name="lineId" value={line.id} />
      <input type="hidden" name="pickListId" value={line.pickListId} />
      <input type="hidden" name="binCode" value={bin} />
      <input type="hidden" name="scanCode" value={itemOk ? item : ""} />
      <input type="hidden" name="manual" value={manual ? "1" : "0"} />
      <input type="hidden" name="qty" value={qtyNum} />
      <input type="hidden" name="shortReason" value={short ? reason : ""} />
      <div className="grid grid-cols-[auto_1fr] items-center gap-3">
        <div className="rounded-2xl bg-[#0c3d3b] px-4 py-3 text-center text-white">
          <p className="text-base font-bold leading-none">BIN</p>
          <p className="text-4xl font-extrabold leading-tight">{line.locationCode || "?"}</p>
        </div>
        <div>
          <p className="text-2xl font-extrabold leading-tight">{line.productName}</p>
          <p className="text-lg font-semibold">
            {line.sku || line.variantName} · uthao <span className="text-2xl font-extrabold">{line.qtyRequired}</span> {line.unit}
          </p>
        </div>
      </div>
      {!line.locationCode ? <p className="text-lg font-bold text-[#9d2c1a]">System mein bin nahi mila. Jis bin se uthao woh scan karo.</p> : null}

      <label className="block text-lg font-bold">
        1. Bin scan {binOk === true ? "✓" : binOk === false ? "· alag bin (system check karega)" : ""}
        <input
          ref={binRef}
          aria-label="Bin scan"
          defaultValue=""
          autoCapitalize="characters"
          autoComplete="off"
          className="ops-wedge mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-2xl font-bold uppercase"
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            setBin(event.currentTarget.value.trim().toUpperCase());
          }}
          onBlur={(event) => {
            if (event.currentTarget.value.trim()) setBin(event.currentTarget.value.trim().toUpperCase());
          }}
        />
      </label>
      <label className="block text-lg font-bold">
        2. Item barcode {itemOk === true ? "✓" : ""}
        <input
          ref={itemRef}
          aria-label="Item scan"
          autoComplete="off"
          autoCapitalize="off"
          className="ops-wedge mt-1 h-14 w-full rounded-2xl border-2 border-black px-4 text-2xl font-bold"
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            const code = event.currentTarget.value.trim();
            if (code) void checkItem(code);
          }}
        />
      </label>
      {note ? <p className={`text-lg font-bold ${itemOk === false ? "text-[#9d2c1a]" : ""}`}>{note}</p> : null}
      <label className="flex min-h-14 items-center gap-3 text-lg font-bold">
        <input type="checkbox" checked={manual} onChange={(event) => setManual(event.target.checked)} className="h-7 w-7" />
        Barcode nahi hai — maine sahi bin aur item dekh liya
      </label>

      <div>
        <p className="text-lg font-bold">3. Kitna uthaya</p>
        <p className="text-5xl font-extrabold">
          {qtyNum} <span className="text-2xl">/ {line.qtyRequired}</span>
        </p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {KEYS.map((key) => (
            <button key={key} type="button" onClick={() => press(key)} className="h-14 rounded-2xl border-2 border-black bg-white text-2xl font-extrabold">
              {key}
            </button>
          ))}
        </div>
      </div>
      {short ? (
        <fieldset className="space-y-2">
          <legend className="text-lg font-bold">Kam kyun hai?</legend>
          <div className="grid grid-cols-2 gap-2">
            {reasons.map((item) => (
              <button
                key={item.code}
                type="button"
                aria-pressed={reason === item.code}
                onClick={() => setReason(item.code)}
                className={`min-h-14 rounded-2xl border-2 px-2 text-lg font-bold ${reason === item.code ? "border-[#0c3d3b] bg-[#e7f3f2]" : "border-black bg-white"}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      <button disabled={!ready} className="inline-flex h-16 w-full items-center justify-center rounded-2xl border-2 border-[#0c3d3b] bg-[#0c3d3b] text-2xl font-bold text-white disabled:opacity-40">
        {short ? "Short confirm" : "Pick confirm"}
      </button>
    </form>
  );
}
