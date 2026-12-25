"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";

import { useRouter } from "next/navigation";
import { confirmRazorpay, placeOrder, applyCheckoutPin, resolveCurrentLocation, type RazorpayPayload } from "@/lib/actions/store";
import { checkoutText, displayAddressLabel, localizedTiming, storedAddressLabel, type CheckoutLang } from "@/lib/checkout-copy";
import { formatInr } from "@/lib/money";
import type { AddressDto } from "@/lib/saved-addresses";

type Step = "address" | "add" | "pay";

type Bill = { subtotalPaise: number; deliveryPaise: number; discountPaise: number; totalPaise: number; taxPaise: number; engineEnabled?: boolean; isMaximum?: boolean; kaarigarDiscountPaise?: number; kaarigarName?: string; discountApplied?: string } | null;
type WalletBill = { enabled: boolean; balancePaise: number } | null;

export function CheckoutFlow({
  lang,
  loggedIn,
  profile,
  addresses,
  headerPin,
  coupon,
  slotId,
  razorpay,
  khata,
  cod,
  ordersOpen,
  closedMessage,
  bill,
  pinMessage,
  deliveryTiming,
  unloadingNoteEnabled = false,
  wallet = null,
}: {
  lang: CheckoutLang | "en" | "hi";
  loggedIn: boolean;
  profile: { name: string; phone: string; email: string; gstin: string };
  addresses: AddressDto[];
  headerPin: string;
  coupon: string;
  slotId: string;
  razorpay: boolean;
  khata: boolean;
  cod: boolean;
  ordersOpen: boolean;
  closedMessage: string;
  bill: Bill;
  pinMessage: string;
  deliveryTiming: string;
  unloadingNoteEnabled?: boolean;
  wallet?: WalletBill;
}) {
  const copy = (key: Parameters<typeof checkoutText>[1], vars?: Record<string, string | number>) => checkoutText(lang, key, vars);
  const router = useRouter();
  const [step, setStep] = useState<Step>("address");
  const [list, setList] = useState(addresses);
  const [selected, setSelected] = useState<AddressDto | null>(addresses.find((row) => row.isDefault && row.serviceable) || addresses.find((row) => row.serviceable) || addresses[0] || null);
  const [editing, setEditing] = useState<AddressDto | null>(null);
  const [savedNote, setSavedNote] = useState("");
  const [state, action, pending] = useActionState(placeOrder, { error: "" });
  const [idempotencyKey] = useState(() => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `ck-${Date.now()}`));
  const opened = useRef("");
  useEffect(() => {
    const payload = state.razorpay;
    if (!payload || opened.current === payload.orderId) return;
    opened.current = payload.orderId;
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => openRazorpay(payload);
    document.body.appendChild(script);
  }, [state.razorpay]);

  if (!loggedIn) return null;

  return (
    <div className="space-y-3 pb-[calc(9rem+env(safe-area-inset-bottom,0px))]" data-testid="checkout-flow">
      {step === "address" ? (
        <AddressSheet
          copy={copy}
          lang={lang}
          deliveryTiming={deliveryTiming}
          note={savedNote}
          addresses={list}
          onAdd={() => {
            setEditing(null);
            setStep("add");
          }}
          onEdit={(address) => {
            setEditing(address);
            setStep("add");
          }}
          onPick={async (address) => {
            setSavedNote("");
            setSelected(address);
            await applyCheckoutPin(address.pincode);
            router.refresh();
            setStep("pay");
          }}
        />
      ) : null}
      {step === "add" ? (
        <AddAddressForm
          copy={copy}
          lang={lang}
          profile={profile}
          headerPin={headerPin}
          editing={editing}
          onCancel={() => setStep(list.length ? "address" : "add")}
          onSaved={async (address) => {
            setList((current) => [address, ...current.filter((row) => row.id !== address.id)]);
            if (!address.serviceable) {
              setSavedNote(copy("saved_not_serviceable"));
              setStep("address");
              return;
            }
            setSavedNote("");
            setSelected(address);
            await applyCheckoutPin(address.pincode);
            router.refresh();
            setStep("pay");
          }}
        />
      ) : null}
      {step === "pay" && selected ? (
        <PlaceOrderStep
          copy={copy}
          address={selected}
          profile={profile}
          coupon={coupon}
          slotId={slotId}
          razorpay={razorpay}
          khata={khata}
          cod={cod}
          ordersOpen={ordersOpen}
          closedMessage={closedMessage}
          bill={bill}
          pinMessage={pinMessage}
          lang={lang}
          state={state}
          action={action}
          pending={pending}
          idempotencyKey={idempotencyKey}
          onChangeAddress={() => setStep("address")}
          unloadingNoteEnabled={unloadingNoteEnabled}
          wallet={wallet}
        />
      ) : null}
    </div>
  );
}

function labelIcon(label: string) {
  const value = label.trim().toLowerCase();
  if (value === "home" || value === "घर") return "⌂";
  if (value === "site" || value === "साइट") return "▣";
  return "•";
}

function AddressSheet({
  copy,
  lang,
  deliveryTiming,
  note,
  addresses,
  onAdd,
  onEdit,
  onPick,
}: {
  copy: (key: Parameters<typeof checkoutText>[1], vars?: Record<string, string | number>) => string;
  lang: string;
  deliveryTiming: string;
  note: string;
  addresses: AddressDto[];
  onAdd: () => void;
  onEdit: (address: AddressDto) => void;
  onPick: (address: AddressDto) => void;
}) {
  return (
    <section className="space-y-3" data-testid="address-sheet">
      <div className="flex items-center gap-2">
        <a href="/cart" aria-label="Back to cart" className="grid h-10 w-10 place-items-center rounded-full text-xl text-ink">←</a>
        <h2 className="text-xl font-medium">{copy("select_address")}</h2>
      </div>
      {deliveryTiming ? <p className="text-sm font-medium text-navy" data-testid="address-delivery-time">{localizedTiming(lang, deliveryTiming)}</p> : null}
      {note ? <p className="text-sm text-navy" data-testid="saved-address-note">{note}</p> : null}
      <button type="button" data-testid="add-address" onClick={onAdd} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-white p-3 text-left">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-paper text-lg text-navy">+</span>
        <span className="text-sm font-medium text-navy">{copy("add_new_address")}</span>
      </button>
      {addresses.length ? <p className="pt-1 text-sm font-medium">{copy("your_saved_address")}</p> : <p className="text-sm text-steel">{copy("no_saved_address")}</p>}
      {addresses.map((address) => (
        <div key={address.id} className="flex items-start gap-3 rounded-2xl border border-line bg-white p-3">
          <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-paper text-sm text-navy" aria-hidden>
            {labelIcon(address.label)}
          </span>
          <button type="button" data-testid="saved-address" onClick={() => onPick(address)} className="min-w-0 flex-1 text-left">
            <p className="text-sm font-medium">{displayAddressLabel(lang, address.label)}</p>
            <p className="text-sm leading-5 text-steel">{address.address}</p>
            <p className="text-sm leading-5 text-steel">{[address.area, address.landmark].filter(Boolean).join(", ")}</p>
            <p className="text-sm leading-5 text-steel">{address.pincode}{address.cityName ? `, ${address.cityName}` : ""}</p>
            {!address.serviceable ? <p className="text-sm text-bad">{copy("pincode_block")}</p> : null}
          </button>
          <button type="button" aria-label={copy("edit_address")} data-testid="edit-address" onClick={() => onEdit(address)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-navy">
            ✎
          </button>
        </div>
      ))}
    </section>
  );
}

function AddAddressForm({
  copy,
  lang,
  profile,
  headerPin,
  editing,
  onCancel,
  onSaved,
}: {
  copy: (key: Parameters<typeof checkoutText>[1], vars?: Record<string, string | number>) => string;
  lang: string;
  profile: { name: string; phone: string };
  headerPin: string;
  editing: AddressDto | null;
  onCancel: () => void;
  onSaved: (address: AddressDto) => void | Promise<void>;
}) {
  const [label, setLabel] = useState(storedAddressLabel(editing?.label || "Home") || "Home");
  const [address, setAddress] = useState(editing?.address || "");
  const [landmark, setLandmark] = useState(editing?.landmark || "");
  const [pincode, setPincode] = useState(editing?.pincode || headerPin);
  const [area, setArea] = useState(editing?.area || "");
  const [name, setName] = useState(editing?.name || profile.name);
  const [phone, setPhone] = useState((editing?.phone || profile.phone).replace(/^91/, ""));
  const [lat, setLat] = useState<number | null>(editing?.lat ?? null);
  const [lon, setLon] = useState<number | null>(editing?.lon ?? null);
  const [contactOpen, setContactOpen] = useState(!profile.name || profile.name.trim().length < 2);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pinNote, setPinNote] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const addressRef = useRef<HTMLInputElement | null>(null);
  const pinRef = useRef<HTMLInputElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const phoneRef = useRef<HTMLInputElement | null>(null);
  const pinTimer = useRef<number | null>(null);

  async function checkPin(next: string) {
    if (!/^[1-9]\d{5}$/.test(next)) {
      setPinNote("");
      if (next) setFieldErrors((current) => ({ ...current, pincode: copy("err_pincode") }));
      else clearFieldError("pincode");
      return;
    }
    const response = await fetch("/api/v1/pincode/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pincode: next }) });
    const body = (await response.json()) as { data?: { status?: string; cityName?: string; timing?: string; code?: string } };
    const pin = body.data;
    if (pin?.status === "ok") {
      setPinNote(copy("pincode_ok", { pin: next, city: pin.cityName || "", timing: localizedTiming(lang, pin.timing || "") }));
      clearFieldError("pincode");
    } else if (pin?.status === "soon") {
      setPinNote("");
      setFieldErrors((current) => ({ ...current, pincode: copy("pincode_soon", { city: pin.cityName || "" }) }));
    } else {
      setPinNote("");
      setFieldErrors((current) => ({ ...current, pincode: copy("pincode_no", { pin: next }) }));
    }
    if (pin?.cityName) setArea(pin.cityName);
    await applyCheckoutPin(next);
  }

  async function useLocation() {
    setStatus(copy("locating"));
    setError("");
    if (!navigator.geolocation) {
      setStatus(copy("location_denied"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const result = await resolveCurrentLocation(position.coords.latitude, position.coords.longitude);
        if (!result.ok) {
          setStatus(result.error || copy("location_outside"));
          return;
        }
        setLat(position.coords.latitude);
        setLon(position.coords.longitude);
        setPincode(result.pincode);
        setArea(result.area);
        setStatus(copy("location_found", { pin: result.pincode, city: result.cityName }));
        await checkPin(result.pincode);
      },
      () => setStatus(copy("location_denied")),
      { enableHighAccuracy: true, timeout: 12000 },
    );
  }

  function clearFieldError(key: string) {
    setFieldErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function showFieldErrors(next: Record<string, string>) {
    setFieldErrors(next);
    const order = ["pincode", "address", "name", "phone"] as const;
    const first = order.find((key) => next[key]);
    const node = first === "pincode" ? pinRef.current : first === "address" ? addressRef.current : first === "name" ? nameRef.current : first === "phone" ? phoneRef.current : null;
    if (first === "name" || first === "phone") setContactOpen(true);
    window.requestAnimationFrame(() => {
      if (!node) return;
      node.style.scrollMarginTop = "108px";
      node.style.scrollMarginBottom = "148px";
      node.scrollIntoView({ block: "center", behavior: "smooth" });
      node.focus({ preventScroll: true });
    });
  }

  function onPinTyped(raw: string) {
    const next = raw.replace(/\D/g, "").slice(0, 6);
    setPincode(next);
    clearFieldError("pincode");
    setPinNote("");
    if (pinTimer.current) window.clearTimeout(pinTimer.current);
    pinTimer.current = window.setTimeout(() => {
      if (next.length === 6) void checkPin(next);
    }, 350);
  }

  async function save() {
    setSaving(true);
    setError("");
    setFieldErrors({});
    const local: Record<string, string> = {};
    if (!/^[1-9]\d{5}$/.test(pincode)) local.pincode = copy("err_pincode");
    if (address.trim().length < 8) local.address = copy("err_address");
    if (name.trim().length < 2) local.name = copy("err_name");
    if (!/^[6-9]\d{9}$/.test(phone.replace(/\D/g, "").slice(-10))) local.phone = copy("err_phone");
    if (Object.keys(local).length) {
      setSaving(false);
      showFieldErrors(local);
      return;
    }
    try {
      const profileResponse = await fetch("/api/v1/me/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      const profileBody = (await profileResponse.json()) as { profile?: { name: string }; error?: string; fieldErrors?: Record<string, string> };
      if (!profileResponse.ok || !profileBody.profile) {
        if (profileBody.fieldErrors && Object.keys(profileBody.fieldErrors).length) showFieldErrors(profileBody.fieldErrors);
        else setError(typeof profileBody.error === "string" ? profileBody.error : copy("err_form"));
        return;
      }
      const payload = { label, name, phone, address, area, landmark, pincode, lat, lon, isDefault: !editing };
      const response = await fetch(editing ? `/api/v1/me/addresses/${editing.id}` : "/api/v1/me/addresses", {
        method: editing ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await response.json()) as { address?: AddressDto; error?: string; fieldErrors?: Record<string, string> };
      if (!response.ok || !body.address) {
        if (body.fieldErrors && Object.keys(body.fieldErrors).length) showFieldErrors(body.fieldErrors);
        else setError(typeof body.error === "string" ? body.error : copy("err_form"));
        return;
      }
      await onSaved(body.address);
    } catch {
      setError(copy("err_form"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-3" data-testid="add-address-form">
      <h2 className="text-xl font-medium">{editing ? copy("edit_address") : copy("add_new_address")}</h2>
      <button type="button" data-testid="use-location" onClick={() => void useLocation()} className="h-12 w-full rounded-xl bg-navy text-sm font-medium text-white">
        {copy("use_location")}
      </button>
      {status ? <p className="text-sm text-steel">{status}</p> : null}
      <label className="block text-sm font-medium">
        {copy("pincode")}
        <input ref={pinRef} data-testid="checkout-pincode" value={pincode} onChange={(event) => onPinTyped(event.target.value)} onBlur={() => void checkPin(pincode)} inputMode="numeric" className="mt-1 h-11 w-full scroll-mt-28 scroll-mb-36 rounded-xl border border-line bg-white px-3 text-base font-normal" />
      </label>
      {fieldErrors.pincode ? <p className="text-sm text-bad" data-testid="error-pincode">{fieldErrors.pincode}</p> : null}
      {pinNote ? <p className="text-sm text-steel" data-testid="pin-status">{pinNote}</p> : null}
      <label className="block text-sm font-medium">
        {copy("house_street")}
        <input ref={addressRef} data-testid="checkout-address" value={address} onChange={(event) => { setAddress(event.target.value); clearFieldError("address"); }} className="mt-1 h-11 w-full scroll-mt-28 scroll-mb-36 rounded-xl border border-line bg-white px-3 text-base font-normal" />
      </label>
      {fieldErrors.address ? <p className="text-sm text-bad" data-testid="error-address">{fieldErrors.address}</p> : null}
      <label className="block text-sm font-medium">
        {copy("landmark")}
        <input value={landmark} onChange={(event) => setLandmark(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-base font-normal" />
      </label>
      <div className="flex gap-2">
        {(["Home", "Work", "Site", "Other"] as const).map((item) => (
          <button key={item} type="button" onClick={() => setLabel(item)} className={`h-10 rounded-full border px-3 text-sm ${label === item ? "border-navy bg-navy text-white" : "border-line bg-white"}`}>{displayAddressLabel(lang, item)}</button>
        ))}
      </div>
      <p className="text-sm text-steel">
        {name || "Customer"} · {phone}{" "}
        <button type="button" className="font-medium text-navy" onClick={() => setContactOpen((value) => !value)}>{copy("change_contact")}</button>
      </p>
      {contactOpen ? (
        <div className="space-y-2">
          <label className="block text-sm font-medium">
            {copy("field_name")}
            <input ref={nameRef} value={name} onChange={(event) => { setName(event.target.value); clearFieldError("name"); }} className="mt-1 h-11 w-full scroll-mt-28 scroll-mb-36 rounded-xl border border-line px-3 font-normal" />
          </label>
          {fieldErrors.name ? <p className="text-sm text-bad">{fieldErrors.name}</p> : null}
          <label className="block text-sm font-medium">
            {copy("field_phone")}
            <input ref={phoneRef} value={phone} onChange={(event) => { setPhone(event.target.value); clearFieldError("phone"); }} className="mt-1 h-11 w-full scroll-mt-28 scroll-mb-36 rounded-xl border border-line px-3 font-normal" />
          </label>
          {fieldErrors.phone ? <p className="text-sm text-bad">{fieldErrors.phone}</p> : null}
        </div>
      ) : null}
      {error ? <p className="text-sm text-bad" role="alert">{error}</p> : null}
      <button type="button" disabled={saving} onClick={() => void save()} className="h-12 w-full rounded-xl bg-amber text-sm font-medium text-white disabled:opacity-60">{copy("save_address")}</button>
      <button type="button" onClick={onCancel} className="h-11 w-full text-sm text-steel">{copy("cancel")}</button>
    </section>
  );
}

function PlaceOrderStep({
  copy,
  address,
  profile,
  coupon,
  slotId,
  razorpay,
  khata,
  cod,
  ordersOpen,
  closedMessage,
  bill,
  pinMessage,
  lang,
  state,
  action,
  pending,
  idempotencyKey,
  onChangeAddress,
  unloadingNoteEnabled = false,
  wallet = null,
}: {
  copy: (key: Parameters<typeof checkoutText>[1], vars?: Record<string, string | number>) => string;
  address: AddressDto;
  profile: { name: string; phone: string; email: string; gstin: string };
  coupon: string;
  slotId: string;
  razorpay: boolean;
  khata: boolean;
  cod: boolean;
  ordersOpen: boolean;
  closedMessage: string;
  bill: Bill;
  pinMessage: string;
  lang: string;
  state: { error: string; fieldErrors?: Record<string, string> };
  action: (formData: FormData) => void;
  pending: boolean;
  idempotencyKey: string;
  onChangeAddress: () => void;
  unloadingNoteEnabled?: boolean;
  wallet?: WalletBill;
}) {
  const [gstinOpen, setGstinOpen] = useState(Boolean(profile.gstin));
  const [couponOpen, setCouponOpen] = useState(Boolean(coupon));
  const [noteOpen, setNoteOpen] = useState(false);
  const [livePin, setLivePin] = useState(pinMessage);
  const [useWallet, setUseWallet] = useState(Boolean(wallet?.enabled && (wallet?.balancePaise || 0) > 0));
  const walletApply = useWallet && bill && wallet ? Math.min(wallet.balancePaise, bill.totalPaise) : 0;
  const duePaise = bill ? Math.max(0, bill.totalPaise - walletApply) : 0;
  useEffect(() => {
    let cancel = false;
    void fetch("/api/v1/pincode/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pincode: address.pincode }) })
      .then((response) => response.json())
      .then((body: { data?: { status?: string; cityName?: string; timing?: string } }) => {
        if (cancel) return;
        const pin = body.data;
        if (pin?.status === "ok") setLivePin(checkoutText(lang, "pincode_ok", { pin: address.pincode, city: pin.cityName || address.cityName || "", timing: localizedTiming(lang, pin.timing || "") }));
        else if (pin?.status === "soon") setLivePin(checkoutText(lang, "pincode_soon", { city: pin.cityName || "" }));
        else setLivePin(checkoutText(lang, "pincode_no", { pin: address.pincode }));
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [address.pincode, address.cityName, lang, pinMessage]);
  const blocked = !address.serviceable;
  const errors = state.fieldErrors || {};
  const phone = useMemo(() => (address.phone || profile.phone).replace(/^91/, ""), [address.phone, profile.phone]);
  return (
    <form action={action} className="space-y-3" data-testid="place-order-step">
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="addressId" value={address.id} />
      <input type="hidden" name="name" value={address.name || profile.name} />
      <input type="hidden" name="phone" value={phone} />
      <input type="hidden" name="email" value={profile.email} />
      <input type="hidden" name="address" value={address.address} />
      <input type="hidden" name="area" value={address.area} />
      <input type="hidden" name="landmark" value={address.landmark} />
      <input type="hidden" name="pincode" value={address.pincode} />
      {address.lat != null ? <input type="hidden" name="dropLat" value={address.lat} /> : null}
      {address.lon != null ? <input type="hidden" name="dropLon" value={address.lon} /> : null}
      {slotId ? <input type="hidden" name="slot" value={slotId} /> : null}
      <div className="rounded-2xl border border-line bg-white p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-medium">{copy("deliver_to")} · {displayAddressLabel(lang, address.label)}</p>
            <p className="text-sm text-steel">{address.address}{address.landmark ? `, ${address.landmark}` : ""}</p>
            <p className="text-sm text-steel">{address.pincode}{address.cityName ? ` · ${address.cityName}` : ""}</p>
          </div>
          <button type="button" onClick={onChangeAddress} className="text-sm font-medium text-navy">{copy("change_address")}</button>
        </div>
        {livePin ? <p className="mt-2 text-sm text-steel">{livePin}</p> : null}
        {blocked ? <p className="mt-2 text-sm text-bad" data-testid="pin-block">{copy("pincode_block")}</p> : null}
        {errors.pincode ? <p className="mt-1 text-sm text-bad">{errors.pincode}</p> : null}
        {errors.name ? <p className="mt-1 text-sm text-bad">{errors.name}</p> : null}
      </div>
      <div className="flex flex-wrap gap-3 text-sm">
        <button type="button" data-testid="toggle-gstin" className="font-medium text-navy" onClick={() => setGstinOpen((value) => !value)}>{copy("add_gstin")}</button>
        <button type="button" data-testid="toggle-coupon" className="font-medium text-navy" onClick={() => setCouponOpen((value) => !value)}>{copy("apply_coupon")}</button>
        <button type="button" data-testid="toggle-note" className="font-medium text-navy" onClick={() => setNoteOpen((value) => !value)}>{copy("add_note")}</button>
      </div>
      {gstinOpen ? <input name="gstin" defaultValue={profile.gstin} placeholder="GSTIN" className="h-11 w-full rounded-xl border border-line px-3" /> : <input type="hidden" name="gstin" value={profile.gstin} />}
      {errors.gstin ? <p className="text-sm text-bad">{errors.gstin}</p> : null}
      {couponOpen ? <input name="coupon" defaultValue={coupon} placeholder="Coupon" className="h-11 w-full rounded-xl border border-line px-3" /> : <input type="hidden" name="coupon" value={coupon} />}
      {noteOpen ? <input name="note" placeholder="Note" className="h-11 w-full rounded-xl border border-line px-3" /> : <input type="hidden" name="note" value="" />}
      {unloadingNoteEnabled ? <input name="unloadingNote" placeholder="Unloading note" className="h-11 w-full rounded-xl border border-line px-3" /> : null}
      {wallet?.enabled && wallet.balancePaise > 0 ? (
        <label className="flex items-start gap-2 rounded-2xl border border-line bg-white p-3 text-sm" data-testid="checkout-wallet">
          <input type="checkbox" name="useWallet" value="true" checked={useWallet} onChange={(event) => setUseWallet(event.target.checked)} className="mt-1" />
          <span>
            <span className="font-medium">{copy("use_wallet")}</span>
            <span className="mt-1 block text-steel">{copy("wallet_balance")}: {formatInr(wallet.balancePaise)}</span>
            <span className="mt-1 block text-xs text-steel">{copy("wallet_help")}</span>
          </span>
        </label>
      ) : null}
      <fieldset className="space-y-2 rounded-2xl border border-line bg-white p-3">
        <legend className="px-1 text-sm font-medium">{copy("payment")}</legend>
        {cod ? <label className="flex items-center gap-2"><input type="radio" name="payment" value="cod" defaultChecked /> {copy("cod")}</label> : null}
        {razorpay ? <label className="flex items-center gap-2"><input type="radio" name="payment" value="razorpay" defaultChecked={!cod} /> {copy("razorpay")}</label> : null}
        {khata ? <label className="flex items-center gap-2"><input type="radio" name="payment" value="khata" /> {copy("khata")}</label> : null}
      </fieldset>
      {bill ? (
        <div className="space-y-1 rounded-2xl border border-line bg-white p-3 text-sm" data-testid="checkout-bill">
          <p className="font-medium">{copy("bill_details")}</p>
          <p className="flex justify-between"><span>Subtotal</span><span>{formatInr(bill.subtotalPaise)}</span></p>
          <p className="flex justify-between"><span>{bill.engineEnabled ? "Delivery charge (maximum)" : "Delivery charge"}</span><span>{formatInr(bill.deliveryPaise)}</span></p>
          {bill.engineEnabled ? <p className="text-xs text-steel">Delivery charge (maximum) {formatInr(bill.deliveryPaise)}. If your order is delivered together with nearby orders, this can be lower and your cash amount will be reduced.</p> : null}
          {bill.engineEnabled ? <p className="text-xs text-steel">Delivery across Lucknow</p> : null}
          <p className="flex justify-between"><span>Other charges</span><span>{formatInr(0)}</span></p>
          {bill.discountPaise ? <p className="flex justify-between" data-testid="checkout-discount"><span>{bill.discountApplied === "kaarigar" ? `Kaarigar discount${bill.kaarigarName ? ` · ${bill.kaarigarName}` : ""}` : "Discount"}</span><span>-{formatInr(bill.discountPaise)}</span></p> : null}
          <p className="flex justify-between font-medium"><span>{copy("grand_total")}</span><span>{formatInr(bill.totalPaise)}</span></p>
          {walletApply ? <p className="flex justify-between" data-testid="checkout-wallet-applied"><span>{copy("wallet_applied")}</span><span>−{formatInr(walletApply)}</span></p> : null}
          {walletApply ? <p className="flex justify-between font-medium"><span>{copy("amount_due")}</span><span>{formatInr(duePaise)}</span></p> : null}
        </div>
      ) : null}
      {state.error ? <p className="text-sm text-bad" role="alert">{state.error}</p> : null}
      {!ordersOpen ? <p className="rounded-xl border border-[#f1d3ca] bg-[#fdf0ec] p-3 text-sm">{closedMessage}</p> : null}
      <button disabled={pending || !ordersOpen || blocked} data-testid="place-order" className="h-12 w-full rounded-xl bg-amber text-sm font-medium text-white disabled:opacity-60">{copy("place_order")}</button>
    </form>
  );
}

type RazorpayCheckout = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };

function openRazorpay(payload: RazorpayPayload) {
  const RazorpayCtor = (window as unknown as { Razorpay?: new (options: unknown) => { open: () => void } }).Razorpay;
  if (!RazorpayCtor) return;
  const client = new RazorpayCtor({
    key: payload.key,
    amount: payload.amount,
    currency: payload.currency,
    order_id: payload.orderId,
    name: payload.name,
    description: payload.description,
    prefill: { contact: payload.phone, email: payload.email },
    handler: (response: RazorpayCheckout) => {
      const data = new FormData();
      data.set("number", payload.number);
      data.set("paymentId", response.razorpay_payment_id);
      data.set("razorpayOrderId", response.razorpay_order_id);
      data.set("signature", response.razorpay_signature);
      void confirmRazorpay(data);
    },
  });
  client.open();
}
