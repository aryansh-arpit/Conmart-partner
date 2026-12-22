"use client";

import { useActionState, useEffect, useRef } from "react";
import { confirmRazorpay, placeOrder, type RazorpayPayload } from "@/lib/actions/store";
import { useLang } from "@/components/language";
import { translateFlash } from "@/lib/i18n/flash";

type Labels = {
  name: string;
  phone: string;
  email: string;
  address: string;
  area: string;
  landmark: string;
  gstin: string;
  notes: string;
  coupon: string;
  payment: string;
  cod: string;
  razorpay: string;
  khata: string;
  place: string;
  guest: string;
};

export function CheckoutForm({
  labels,
  defaults,
  razorpay,
  khata,
  cod = true,
  coupon,
  pincode,
  slotId = "",
  ordersOpen = true,
  closedMessage = "",
}: {
  labels: Labels;
  defaults: { name: string; phone: string; email: string; gstin: string };
  razorpay: boolean;
  khata: boolean;
  cod?: boolean;
  coupon: string;
  pincode: string;
  slotId?: string;
  ordersOpen?: boolean;
  closedMessage?: string;
}) {
  const { lang, t } = useLang();
  const copy = {
    name: t("name"),
    phone: t("phone"),
    email: t("email"),
    address: t("address"),
    area: t("area"),
    landmark: t("landmark"),
    gstin: t("gstin"),
    notes: t("notes"),
    coupon: t("coupon"),
    payment: t("payment"),
    cod: t("cod"),
    razorpay: t("razorpay"),
    khata: t("khata"),
    place: t("place_order"),
    guest: t("guest_ok"),
  };
  void labels;
  const [state, action, pending] = useActionState(placeOrder, { error: "" });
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
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="pincode" value={pincode} />
      {slotId ? <input type="hidden" name="slot" value={slotId} /> : null}
      <Field label={copy.name} name="name" required defaultValue={defaults.name} autoComplete="name" />
      <Field label={copy.phone} name="phone" required defaultValue={defaults.phone} inputMode="numeric" autoComplete="tel" readOnly />
      <Field label={copy.email} name="email" defaultValue={defaults.email} autoComplete="email" />
      <Field label={copy.address} name="address" required />
      <Field label={copy.area} name="area" />
      <Field label={copy.landmark} name="landmark" />
      <Field label={copy.gstin} name="gstin" defaultValue={defaults.gstin} autoCapitalize="characters" />
      <Field label={copy.notes} name="note" />
      <Field label={copy.coupon} name="coupon" defaultValue={coupon} />
      <fieldset className="space-y-2 rounded-2xl border border-line bg-white p-3">
        <legend className="px-1 text-sm font-semibold">{copy.payment}</legend>
        {cod ? <label className="flex items-center gap-2"><input type="radio" name="payment" value="cod" defaultChecked /> {copy.cod}</label> : null}
        {razorpay ? <label className="flex items-center gap-2"><input type="radio" name="payment" value="razorpay" defaultChecked={!cod} /> {copy.razorpay}</label> : null}
        {khata ? <label className="flex items-center gap-2"><input type="radio" name="payment" value="khata" /> {copy.khata}</label> : null}
      </fieldset>
      {state.error ? <p className="text-sm text-bad">{translateFlash(lang, state.error)}</p> : null}
      {!ordersOpen ? <p className="rounded-xl border border-[#f1d3ca] bg-[#fdf0ec] p-3 text-sm">{translateFlash(lang, closedMessage) || closedMessage}</p> : null}
      <p className="text-xs text-steel">{copy.guest}</p>
      <button disabled={pending || !ordersOpen} className="mb-2 h-12 w-full scroll-mb-28 rounded-xl bg-coral-dk font-semibold text-white disabled:opacity-60">{copy.place}</button>
    </form>
  );
}

function Field(props: { label: string; name: string; defaultValue?: string; required?: boolean; inputMode?: "tel" | "text" | "numeric"; autoComplete?: string; autoCapitalize?: string; readOnly?: boolean }) {
  return (
    <label className="block text-sm font-semibold">
      {props.label}
      <input
        name={props.name}
        required={props.required}
        defaultValue={props.defaultValue}
        inputMode={props.inputMode}
        autoComplete={props.autoComplete}
        autoCapitalize={props.autoCapitalize}
        readOnly={props.readOnly}
        className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-base font-normal read-only:bg-paper"
      />
    </label>
  );
}

type RazorpayCheckout = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};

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
