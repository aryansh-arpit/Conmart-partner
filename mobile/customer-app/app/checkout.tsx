import { formatPaise, formatWeight, normalizePhone, pinSummary, vehicleForLoadKg, vehicleLabel, type CheckoutQuote } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Text } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Banner, Button, Card, Field, Muted, Screen, errorText } from "@/src/ui";

export default function CheckoutScreen() {
  const { city, pin, customer, acceptOrders, orderMessage, cart } = useSession();
  const router = useRouter();
  const [name, setName] = useState(customer?.name ?? "");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [address, setAddress] = useState("");
  const [area, setArea] = useState(city.locality);
  const [landmark, setLandmark] = useState("");
  const [notes, setNotes] = useState("");
  const [coupon, setCoupon] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ordersOpen = acceptOrders && quote?.acceptOrders === true;

  useEffect(() => {
    if (!pin || pin.status !== "ok") {
      setQuote(null);
      return;
    }
    let active = true;
    void api
      .quote({ pincode: pin.code, coupon: appliedCoupon })
      .then((next) => {
        if (active) setQuote(next);
      })
      .catch((cause: unknown) => {
        if (active) setMessage(errorText(cause));
      });
    return () => {
      active = false;
    };
  }, [pin, appliedCoupon, cart]);

  async function place() {
    if (!ordersOpen || !pin || pin.status !== "ok") return;
    if (!name.trim() || !address.trim() || !normalizePhone(phone)) {
      setMessage("Add your name, a 10-digit mobile number, and the site address.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.placeOrder({
        name: name.trim(),
        phone,
        address: address.trim(),
        area: area.trim(),
        landmark: landmark.trim(),
        pincode: pin.code,
        coupon: appliedCoupon,
        note: notes.trim(),
      });
      setMessage(result.ok ? `Order ${result.number} placed.` : result.message);
    } catch (cause) {
      setMessage(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  const grams = (quote?.lines ?? []).reduce((sum, line) => sum + line.weightGrams * line.qty, 0);

  return (
    <Screen>
      {!ordersOpen ? (
        <Banner>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Ordering is paused</Text>
          <Muted>{quote?.closedMessage || orderMessage}</Muted>
          <Muted>You can still check the quote. Place order stays locked, and nothing is sent to the store.</Muted>
        </Banner>
      ) : null}
      {pin?.status === "ok" ? (
        <Card>
          <Text style={{ color: colors.teal, fontWeight: "800" }}>{pinSummary(pin)}</Text>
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
      <Field label="Note for the rider" value={notes} onChangeText={setNotes} multiline />
      <Field label="Coupon" value={coupon} onChangeText={setCoupon} autoCapitalize="characters" placeholder="Coupon code" />
      <Button label="Apply coupon" tone="ghost" onPress={() => setAppliedCoupon(coupon.trim())} />
      <Card>
        <Text style={{ color: colors.ink, fontWeight: "800" }}>Cash on delivery</Text>
        <Muted>Phase 2 place-order is COD. UPI, Razorpay, and Khata are not on this contract yet.</Muted>
      </Card>
      <Card>
        {quote?.quote ? (
          <>
            <Text style={{ color: colors.ink }}>Subtotal {formatPaise(quote.quote.subtotalPaise)}</Text>
            <Text style={{ color: colors.ink }}>Discount {formatPaise(quote.quote.discountPaise)}</Text>
            <Text style={{ color: colors.ink }}>Delivery {formatPaise(quote.quote.deliveryPaise)}</Text>
            <Text style={{ color: colors.ink }}>GST included {formatPaise(quote.quote.taxPaise)}</Text>
            <Text style={{ color: colors.ink, fontWeight: "800", fontSize: 18 }}>Total {formatPaise(quote.quote.totalPaise)}</Text>
            <Muted>
              {formatWeight(grams / 1000)} · {vehicleLabel(vehicleForLoadKg(grams / 1000))}
            </Muted>
            {quote.pin ? <Muted>{quote.pin.cityName} · {quote.pin.timing}</Muted> : null}
            <Muted>Prices include GST.</Muted>
          </>
        ) : (
          <Muted>{quote?.error || message || "Add items and a serviceable pincode to see the quote."}</Muted>
        )}
      </Card>
      {message ? <Muted>{message}</Muted> : null}
      <Button label={ordersOpen ? (busy ? "Placing…" : "Place COD order") : "Ordering is paused"} disabled={!ordersOpen || busy || !quote?.quote} onPress={() => void place()} />
    </Screen>
  );
}
