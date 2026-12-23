"use client";

import { useState } from "react";
import { checkoutText, displayAddressLabel } from "@/lib/checkout-copy";
import type { AddressDto } from "@/lib/saved-addresses";

export function AccountAddresses({ lang, addresses }: { lang: string; addresses: AddressDto[] }) {
  const copy = (key: Parameters<typeof checkoutText>[1]) => checkoutText(lang, key);
  const [rows, setRows] = useState(addresses);
  const [error, setError] = useState("");

  async function remove(id: number) {
    const response = await fetch(`/api/v1/me/addresses/${id}`, { method: "DELETE" });
    if (!response.ok) {
      setError("Could not delete that address.");
      return;
    }
    setRows((current) => current.filter((row) => row.id !== id));
  }

  async function makeDefault(id: number) {
    const response = await fetch(`/api/v1/me/addresses/${id}/default`, { method: "POST" });
    const body = (await response.json()) as { address?: AddressDto };
    if (!body.address) return;
    setRows((current) => current.map((row) => ({ ...row, isDefault: row.id === id })));
  }

  return (
    <section className="space-y-2" data-testid="account-addresses">
      <h2 className="text-lg font-medium">{copy("account_addresses")}</h2>
      {error ? <p className="text-sm text-bad">{error}</p> : null}
      {rows.map((address) => (
        <div key={address.id} className="rounded-2xl border border-line bg-white p-3 text-sm">
          <p className="font-medium">{displayAddressLabel(lang, address.label)}{address.isDefault ? ` · ${copy("default_address")}` : ""}</p>
          <p className="text-steel">{address.address} · {address.pincode}</p>
          <div className="mt-2 flex gap-3">
            {!address.isDefault ? <button type="button" className="text-navy" onClick={() => void makeDefault(address.id)}>{copy("set_default")}</button> : null}
            <button type="button" className="text-bad" onClick={() => void remove(address.id)}>{copy("delete_address")}</button>
          </div>
        </div>
      ))}
    </section>
  );
}
