import {
  formatPaise,
  formatWeight,
  normalizePhone,
  PAYMENT_LABEL,
  vehicleLabel,
  weightClassLabel,
  type PaymentMethod,
  type QuoteResult,
} from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Badge, Banner, Button, Card, Field, Muted, Screen, errorText } from "@/src/ui";

const METHODS: PaymentMethod[] = ["cod", "upi", "razorpay", "khata"];

export default function CheckoutScreen() {
  const { city, pin, customer, acceptOrders, orderMessage, cart } = useSession();
  const router = useRouter();
  const [name, setName] = useState(customer?.name ?? "");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [address, setAddress] = useState("");
  const [area, setArea] = useState(city.locality);
  const [landmark, setLandmark] = useState("");
  const [gstin, setGstin] = useState("");
  const [notes, setNotes] = useState("");
  const [coupon, setCoupon] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cod");
  const [quote, setQuote] = useState<QuoteResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pin || pin.status !== "ok") {
      setQuote(null);
      return;
    }
    let active = true;
    void api
      .quote({ citySlug: pin.citySlug, pincode: pin.code, couponCode: appliedCoupon || null })
      .then((next) => {
        if (active) setQuote(next);
      })
      .catch((cause: unknown) => {
        if (active) setQuote({ ok: false, accept_orders: false, error: errorText(cause) });
      });
    return () => {
      active = false;
    };
  }, [pin, appliedCoupon, cart]);

  async function place() {
    if (!acceptOrders || !pin || pin.status !== "ok") return;
    if (!name.trim() || !address.trim() || !normalizePhone(phone)) {
      setMessage("Add your name, a 10-digit mobile number, and the site address.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.placeOrder({
        citySlug: pin.citySlug,
        pincode: pin.code,
        name: name.trim(),
        phone,
        address: address.trim(),
        area: area.trim(),
        landmark: landmark.trim(),
        gstin: gstin.trim(),
        notes: notes.trim(),
        paymentMethod: method,
        couponCode: appliedCoupon || null,
      });
      if (!result.ok) setMessage(result.message);
    } catch (cause) {
      setMessage(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      {!acceptOrders ? (
        <Banner>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Ordering is paused</Text>
          <Muted>{orderMessage}</Muted>
          <Muted>You can still check the quote. The place-order button stays locked, and nothing is sent to the store.</Muted>
        </Banner>
      ) : null}
      {pin?.status === "ok" ? (
        <Card>
          <Text style={{ color: colors.teal, fontWeight: "800" }}>{pin.message}</Text>
        </Card>
      ) : (
        <Card>
          <Muted>Check a serviceable pincode before the quote.</Muted>
          <Button label="Choose city & pincode" tone="teal" onPress={() => router.push("/city")} />
        </Card>
      )}
      <Field label="Name" value={name} onChangeText={setName} placeholder="Site contact" />
      <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="10-digit mobile" maxLength={10} />
      <Field label="Site / house address" value={address} onChangeText={setAddress} placeholder="House, street, site gate" />
      <Field label="Area" value={area} onChangeText={setArea} />
      <Field label="Landmark" value={landmark} onChangeText={setLandmark} />
      <Field label="GSTIN (optional)" value={gstin} onChangeText={setGstin} autoCapitalize="characters" />
      <Field label="Note for the rider" value={notes} onChangeText={setNotes} multiline />
      <Field label="Coupon" value={coupon} onChangeText={setCoupon} autoCapitalize="characters" placeholder="WELCOME10 on the practice quote" />
      <Button label="Apply coupon" tone="ghost" onPress={() => setAppliedCoupon(coupon.trim())} />
      <Text style={{ color: colors.ink, fontWeight: "800" }}>Payment</Text>
      <View style={{ gap: 8 }}>
        {METHODS.map((item) => {
          const locked = item === "khata" && !customer;
          return (
            <Pressable key={item} onPress={() => (locked ? router.push("/login") : setMethod(item))}>
              <Card>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <Text style={{ color: colors.ink, fontWeight: "700" }}>{PAYMENT_LABEL[item]}</Text>
                  {method === item && !locked ? <Badge label="Selected" tone="coral" /> : null}
                </View>
                {locked ? <Muted>Log in to use Khata.</Muted> : null}
              </Card>
            </Pressable>
          );
        })}
      </View>
      <Card>
        {quote?.ok ? (
          <>
            <Text style={{ color: colors.ink }}>Subtotal {formatPaise(quote.subtotalPaise)}</Text>
            <Text style={{ color: colors.ink }}>Discount {formatPaise(quote.discountPaise)}</Text>
            <Text style={{ color: colors.ink }}>Delivery {formatPaise(quote.deliveryPaise)}</Text>
            <Text style={{ color: colors.ink }}>GST included {formatPaise(quote.taxPaise)}</Text>
            <Text style={{ color: colors.ink, fontWeight: "800", fontSize: 18 }}>Total {formatPaise(quote.totalPaise)}</Text>
            <Muted>
              {formatWeight(quote.totalWeightKg)} · {weightClassLabel(quote.weightClass)} · {vehicleLabel(quote.vehicleClass)}
            </Muted>
            <Muted>Prices include GST. Delivery is inside the city radius.</Muted>
          </>
        ) : (
          <Muted>{quote?.error ?? "Add items and a serviceable pincode to see the quote."}</Muted>
        )}
      </Card>
      {message ? <Muted>{message}</Muted> : null}
      <Button label={acceptOrders ? (busy ? "Placing…" : "Place order") : "Ordering is paused"} disabled={!acceptOrders || busy || !quote?.ok} onPress={() => void place()} />
    </Screen>
  );
}
