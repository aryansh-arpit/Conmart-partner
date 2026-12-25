"use client";

import { useState } from "react";

export function NeedHelp({ orderId, token }: { orderId: number; token?: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");
  async function submit() {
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
  return (
    <section className="rounded-2xl border border-line bg-white p-3" data-need-help="1">
      <button type="button" onClick={() => setOpen((value) => !value)} className="text-sm font-semibold text-navy">Need help</button>
      {open ? (
        <div className="mt-2 space-y-2">
          <textarea value={message} onChange={(event) => setMessage(event.target.value)} className="min-h-20 w-full rounded-xl border border-line p-2 text-sm" placeholder="Tell us what happened with this order" />
          <button type="button" onClick={() => void submit()} className="h-11 rounded-xl bg-navy px-4 text-sm font-semibold text-white">Send</button>
          {status ? <p className="text-sm text-steel">{status}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
