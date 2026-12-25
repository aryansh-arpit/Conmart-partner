"use client";

import { useState } from "react";

type ReturnItem = { itemId: number; orderId: number; name: string; qty: number; imageUrl: string | null; deliveredAtLabel?: string };

const REASONS = [
  { code: "damaged", en: "Damaged/toota-phoota", hi: "डैमेज / टूटा-फूटा", hinglish: "Damaged/toota-phoota" },
  { code: "defective", en: "Defective/kaam nahi kar raha", hi: "खराब / काम नहीं कर रहा", hinglish: "Defective/kaam nahi kar raha" },
  { code: "change_of_mind", en: "Pasand nahi aaya / kuch aur chahiye", hi: "पसंद नहीं आया / कुछ और चाहिए", hinglish: "Pasand nahi aaya / kuch aur chahiye" },
  { code: "other", en: "Other (write)", hi: "अन्य (लिखें)", hinglish: "Other (likho)" },
] as const;

function copy(lang: "en" | "hi" | "hinglish", en: string, hi: string, hinglish: string) {
  if (lang === "hi") return hi;
  if (lang === "hinglish") return hinglish;
  return en;
}

export function NeedHelp({
  orderId,
  token,
  policy,
  lang = "hinglish",
  delivered = false,
  loggedIn = false,
}: {
  orderId: number;
  token?: string;
  policy?: string;
  lang?: "en" | "hi" | "hinglish";
  delivered?: boolean;
  loggedIn?: boolean;
}) {
  const line = policy || "3 din ke andar exchange; damage 12 ghante ke andar report karein.";
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");
  const [items, setItems] = useState<ReturnItem[]>([]);
  const [itemId, setItemId] = useState(0);
  const [reason, setReason] = useState("");
  const [reasonText, setReasonText] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);

  async function loadItems() {
    const response = await fetch("/api/v1/me/returns/items", { credentials: "same-origin", cache: "no-store" });
    const json = (await response.json()) as { ok?: boolean; data?: { items?: ReturnItem[] } };
    const rows = (json.data?.items || []).filter((row) => row.orderId === orderId);
    setItems(rows);
    if (rows[0]) setItemId(rows[0].itemId);
  }

  async function submitNote() {
    setStatus("");
    const response = await fetch(`/api/v1/orders/${orderId}/support${token ? `?token=${encodeURIComponent(token)}` : ""}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message, token }),
    });
    const json = (await response.json()) as { ok?: boolean; error?: { message?: string } };
    setStatus(json.ok ? "We received your note. Support will reply by email." : json.error?.message || "Could not send that note.");
    if (json.ok) setMessage("");
  }

  async function submitReturn() {
    setStatus("");
    let photoUrl = "";
    if (photo && (reason === "damaged" || reason === "defective")) {
      const buffer = await photo.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      const uploaded = await fetch(`/api/v1/orders/${orderId}/returns/photo`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ photoBase64: btoa(binary), contentType: photo.type || "image/jpeg" }),
      });
      const photoJson = (await uploaded.json()) as { ok?: boolean; data?: { photoUrl?: string }; error?: { message?: string } };
      if (!photoJson.ok || !photoJson.data?.photoUrl) {
        setStatus(photoJson.error?.message || "Could not upload that photo.");
        return;
      }
      photoUrl = photoJson.data.photoUrl;
    }
    const response = await fetch(`/api/v1/orders/${orderId}/returns`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-conmart-lang": lang },
      body: JSON.stringify({ itemId, qty: 1, reasonCode: reason, reasonText, photoUrl }),
    });
    const json = (await response.json()) as { ok?: boolean; data?: { guidance?: { en?: string; hi?: string; hinglish?: string }; returnCaseId?: number; kind?: string }; error?: { message?: string; messages?: { en?: string; hi?: string; hinglish?: string } } };
    if (!json.ok) {
      setStatus(json.error?.messages?.[lang] || json.error?.message || "Could not open that request.");
      return;
    }
    setStatus(json.data?.guidance?.[lang] || json.data?.guidance?.hinglish || "Request opened.");
  }

  return (
    <section className="rounded-2xl border border-line bg-white p-3" data-need-help="1">
      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
          if (delivered && loggedIn) void loadItems();
        }}
        className="text-sm font-semibold text-navy"
      >
        Need help
      </button>
      <p className="mt-1 text-xs text-steel" data-testid="return-window-copy">{line}</p>
      {open && delivered && loggedIn ? (
        <div className="mt-2 space-y-2" data-testid="need-help-return">
          <p className="text-sm font-semibold text-navy">{copy(lang, "Which delivered item?", "कौन सा डिलीवर आइटम?", "Kaunsa delivered item?")}</p>
          <div className="space-y-1">
            {items.map((item) => (
              <button key={item.itemId} type="button" onClick={() => setItemId(item.itemId)} className={`flex w-full items-center gap-2 rounded-xl border p-2 text-left text-sm ${itemId === item.itemId ? "border-navy" : "border-line"}`}>
                {item.imageUrl ? <img src={item.imageUrl} alt="" className="h-10 w-10 rounded-lg object-contain" /> : <span className="grid h-10 w-10 place-items-center rounded-lg bg-paper text-xs">C</span>}
                <span>{item.name} × {item.qty}{item.deliveredAtLabel ? <span className="block text-[11px] text-steel">{item.deliveredAtLabel}</span> : null}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {REASONS.map((row) => (
              <button key={row.code} type="button" onClick={() => setReason(row.code)} className={`rounded-full border px-3 py-2 text-sm ${reason === row.code ? "border-navy bg-navy text-white" : "border-line"}`}>
                {row[lang]}
              </button>
            ))}
          </div>
          {reason === "other" ? <input value={reasonText} onChange={(event) => setReasonText(event.target.value)} className="h-11 w-full rounded-xl border border-line px-3" placeholder={copy(lang, "Write the reason", "कारण लिखें", "Reason likho")} /> : null}
          {reason === "damaged" || reason === "defective" ? (
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhoto(event.target.files?.[0] || null)} className="block w-full text-sm" />
          ) : null}
          <button type="button" disabled={!itemId || !reason || (reason === "other" && !reasonText.trim())} onClick={() => void submitReturn()} className="h-11 rounded-xl bg-navy px-4 text-sm font-semibold text-white disabled:opacity-50">
            {copy(lang, "Send return request", "रिटर्न अनुरोध भेजें", "Return request bhejo")}
          </button>
          {status ? <p className="text-sm text-steel">{status}</p> : null}
        </div>
      ) : null}
      {open && !(delivered && loggedIn) ? (
        <div className="mt-2 space-y-2">
          <textarea value={message} onChange={(event) => setMessage(event.target.value)} className="min-h-20 w-full rounded-xl border border-line p-2 text-sm" placeholder="Tell us what happened with this order" />
          <button type="button" onClick={() => void submitNote()} className="h-11 rounded-xl bg-navy px-4 text-sm font-semibold text-white">Send</button>
          {status ? <p className="text-sm text-steel">{status}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
