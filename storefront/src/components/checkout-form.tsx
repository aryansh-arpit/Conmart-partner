"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { checkCheckoutPinLive, confirmRazorpay, placeOrder, syncCheckoutPin, type PlaceOrderState, type RazorpayPayload } from "@/lib/actions/store";
import type { CheckoutFieldErrors } from "@/lib/checkout-errors";
import type { UiLang } from "@/lib/i18n";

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
  pincode: string;
  payment: string;
  cod: string;
  razorpay: string;
  khata: string;
  place: string;
  guest: string;
};

type FormValues = {
  name: string;
  phone: string;
  email: string;
  address: string;
  area: string;
  landmark: string;
  gstin: string;
  note: string;
  coupon: string;
  pincode: string;
};

const PIN_RE = /^[1-9]\d{5}$/;
const FIELD_ORDER = ["name", "phone", "email", "address", "area", "landmark", "gstin", "note", "coupon", "pincode", "payment"] as const;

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
  lang = "en",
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
  lang?: UiLang;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(placeOrder, { error: "" } as PlaceOrderState);
  const [values, setValues] = useState<FormValues>({
    name: defaults.name,
    phone: defaults.phone,
    email: defaults.email,
    address: "",
    area: "",
    landmark: "",
    gstin: defaults.gstin,
    note: "",
    coupon,
    pincode,
  });
  const [fieldErrors, setFieldErrors] = useState<CheckoutFieldErrors>({});
  const [summary, setSummary] = useState("");
  const opened = useRef("");
  const seenState = useRef(state);
  const pinRef = useRef(values.pincode);
  const pinCheckReady = useRef(false);
  pinRef.current = values.pincode;

  useEffect(() => {
    pinCheckReady.current = true;
  }, []);

  useEffect(() => {
    const payload = state.razorpay;
    if (!payload || opened.current === payload.orderId) return;
    opened.current = payload.orderId;
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => openRazorpay(payload);
    document.body.appendChild(script);
  }, [state.razorpay]);

  useEffect(() => {
    if (seenState.current === state) return;
    seenState.current = state;
    const nextErrors = state.fieldErrors || {};
    setFieldErrors(nextErrors);
    setSummary(state.error || "");
    const first = FIELD_ORDER.find((field) => nextErrors[field]);
    if (!first) return;
    window.requestAnimationFrame(() => revealField(formRef.current, first));
  }, [state]);

  useEffect(() => {
    const pin = values.pincode;
    if (!PIN_RE.test(pin)) return;
    const handle = window.setTimeout(() => {
      void checkCheckoutPinLive(pin).then((result) => {
        if (pinRef.current !== pin) return;
        setFieldErrors((current) => {
          if (result.ok) {
            if (!current.pincode) return current;
            const next = { ...current };
            delete next.pincode;
            return next;
          }
          return { ...current, pincode: result.message };
        });
        if (result.ok && pinCheckReady.current) router.refresh();
        pinCheckReady.current = true;
      });
    }, 350);
    return () => window.clearTimeout(handle);
  }, [values.pincode, router, lang]);

  function clearFieldError(name: keyof FormValues | "payment") {
    setSummary("");
    setFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  function setField(name: keyof FormValues, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    clearFieldError(name);
  }

  async function onPincodeChange(raw: string) {
    const next = raw.replace(/\D/g, "").slice(0, 6);
    setField("pincode", next);
    if (PIN_RE.test(next)) await syncCheckoutPin(next);
  }

  return (
    <form ref={formRef} action={action} className="space-y-3" noValidate>
      {slotId ? <input type="hidden" name="slot" value={slotId} /> : null}
      <Field label={labels.name} name="name" required value={values.name} onChange={(value) => setField("name", value)} autoComplete="name" error={fieldErrors.name} />
      <Field label={labels.phone} name="phone" required value={values.phone} onChange={(value) => setField("phone", value)} inputMode="numeric" autoComplete="tel" readOnly error={fieldErrors.phone} />
      <Field label={labels.email} name="email" value={values.email} onChange={(value) => setField("email", value)} autoComplete="email" error={fieldErrors.email} />
      <Field label={labels.address} name="address" required value={values.address} onChange={(value) => setField("address", value)} error={fieldErrors.address} />
      <Field label={labels.area} name="area" value={values.area} onChange={(value) => setField("area", value)} error={fieldErrors.area} />
      <Field label={labels.landmark} name="landmark" value={values.landmark} onChange={(value) => setField("landmark", value)} error={fieldErrors.landmark} />
      <Field
        label={labels.pincode}
        name="pincode"
        required
        value={values.pincode}
        onChange={(value) => { void onPincodeChange(value); }}
        inputMode="numeric"
        autoComplete="postal-code"
        maxLength={6}
        error={fieldErrors.pincode}
        testId="checkout-pincode"
      />
      <Field label={labels.gstin} name="gstin" value={values.gstin} onChange={(value) => setField("gstin", value)} autoCapitalize="characters" error={fieldErrors.gstin} />
      <Field label={labels.notes} name="note" value={values.note} onChange={(value) => setField("note", value)} error={fieldErrors.note} />
      <Field label={labels.coupon} name="coupon" value={values.coupon} onChange={(value) => setField("coupon", value)} error={fieldErrors.coupon} />
      <fieldset className="space-y-2 rounded-2xl border border-line bg-white p-3">
        <legend className="px-1 text-sm font-semibold">{labels.payment}</legend>
        {cod ? <label className="flex items-center gap-2"><input type="radio" name="payment" value="cod" defaultChecked onChange={() => clearFieldError("payment")} /> {labels.cod}</label> : null}
        {razorpay ? <label className="flex items-center gap-2"><input type="radio" name="payment" value="razorpay" defaultChecked={!cod} onChange={() => clearFieldError("payment")} /> {labels.razorpay}</label> : null}
        {khata ? <label className="flex items-center gap-2"><input type="radio" name="payment" value="khata" onChange={() => clearFieldError("payment")} /> {labels.khata}</label> : null}
        {fieldErrors.payment ? <p className="text-sm text-bad" role="alert">{fieldErrors.payment}</p> : null}
      </fieldset>
      {summary ? <p className="text-sm text-bad" role="alert" data-testid="checkout-form-error">{summary}</p> : null}
      {!ordersOpen ? <p className="rounded-xl border border-[#f1d3ca] bg-[#fdf0ec] p-3 text-sm">{closedMessage}</p> : null}
      <p className="text-xs text-steel">{labels.guest}</p>
      <button disabled={pending || !ordersOpen} className="mb-2 h-12 w-full scroll-mb-28 rounded-xl bg-amber font-semibold text-navy disabled:opacity-60">{labels.place}</button>
    </form>
  );
}

function revealField(form: HTMLFormElement | null, name: string) {
  const input = form?.querySelector<HTMLElement>(`[name="${name}"]`);
  if (!input) return;
  input.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  if (input instanceof HTMLInputElement || input instanceof HTMLSelectElement || input instanceof HTMLTextAreaElement) {
    input.focus({ preventScroll: true });
  }
}

function Field(props: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  required?: boolean;
  inputMode?: "tel" | "text" | "numeric";
  autoComplete?: string;
  autoCapitalize?: string;
  readOnly?: boolean;
  maxLength?: number;
  testId?: string;
}) {
  const errorId = `${props.name}-error`;
  return (
    <label className="block text-sm font-semibold">
      {props.label}
      <input
        name={props.name}
        required={props.required}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        inputMode={props.inputMode}
        autoComplete={props.autoComplete}
        autoCapitalize={props.autoCapitalize}
        readOnly={props.readOnly}
        maxLength={props.maxLength}
        data-testid={props.testId}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error ? errorId : undefined}
        className="mt-1 h-11 w-full scroll-mt-32 scroll-mb-32 rounded-xl border border-line bg-white px-3 text-base font-normal read-only:bg-paper"
      />
      {props.error ? <p id={errorId} className="mt-1 text-sm font-normal text-bad" role="alert" data-testid={`checkout-error-${props.name}`}>{props.error}</p> : null}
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
