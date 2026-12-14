import {
  ADDRESS_TYPES,
  DELIVERY_INSTRUCTIONS,
  DELIVERY_NOTE_MAX,
  colors,
  deliverySlotOptions,
  formatPaise,
  normalizePhone,
  radii,
  toggleDeliveryInstruction,
  cartLoad,
  loadLabel,
  type AddressType,
  type CheckoutQuote,
  type DeliveryInstructionCode,
  type DeliverySlotId,
  type PinCheck,
} from "@conmart/shared";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Banner, Muted, ProductImage, errorText } from "@/src/ui";

type Errors = Partial<Record<"name" | "phone" | "address" | "pincode" | "siteName" | "sitePhone", string>>;

export default function CheckoutScreen() {
  const { city, pin, customer, acceptOrders, orderMessage, cart, checkPin } = useSession();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [name, setName] = useState(customer?.name ?? "");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [addressType, setAddressType] = useState<AddressType>("home");
  const [address, setAddress] = useState("");
  const [area, setArea] = useState("");
  const [landmark, setLandmark] = useState("");
  const [pincode, setPincode] = useState(pin?.code ?? "");
  const [pinResult, setPinResult] = useState<PinCheck | null>(pin);
  const [pinBusy, setPinBusy] = useState(false);

  const [slot, setSlot] = useState<DeliverySlotId>("express");
  const [instructions, setInstructions] = useState<DeliveryInstructionCode[]>([]);
  const [note, setNote] = useState("");
  const [siteOpen, setSiteOpen] = useState(false);
  const [siteName, setSiteName] = useState("");
  const [sitePhone, setSitePhone] = useState("");

  const [coupon, setCoupon] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [couponTick, setCouponTick] = useState(0);
  const [couponMessage, setCouponMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const lines = quote?.lines?.length ? quote.lines : cart?.lines ?? [];
  const ordersOpen = acceptOrders && quote?.acceptOrders === true;
  const pinOk = pinResult?.status === "ok";

  // Keep the checkout pincode in sync if the customer changes it on the city screen.
  useEffect(() => {
    if (pin && pin.code !== pincode) {
      setPincode(pin.code);
      setPinResult(pin);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin?.code, pin?.status]);

  useEffect(() => {
    if (!pinOk || !pinResult) {
      setQuote(null);
      return;
    }
    let active = true;
    setQuoteBusy(true);
    void api
      .quote({ pincode: pinResult.code, coupon: appliedCoupon })
      .then((next) => {
        if (!active) return;
        setQuote(next);
        if (appliedCoupon) {
          if (next.quote && next.quote.discountPaise > 0) setCouponMessage({ ok: true, text: "Coupon " + appliedCoupon + " applied. You saved " + formatPaise(next.quote.discountPaise) + "." });
          else setCouponMessage({ ok: false, text: next.error || "That coupon could not be applied." });
        }
      })
      .catch((cause: unknown) => {
        if (active) setMessage(errorText(cause));
      })
      .finally(() => {
        if (active) setQuoteBusy(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinResult?.code, pinResult?.status, appliedCoupon, couponTick, cart]);

  async function onPincodeChange(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 6);
    setPincode(digits);
    setTouched((prev) => ({ ...prev, pincode: true }));
    if (digits.length < 6) {
      setPinResult(null);
      return;
    }
    setPinBusy(true);
    try {
      setPinResult(await checkPin(digits));
    } catch (cause) {
      setMessage(errorText(cause));
    } finally {
      setPinBusy(false);
    }
  }

  const slots = useMemo(() => deliverySlotOptions(pinResult?.status === "ok" ? pinResult.timing : null), [pinResult]);
  useEffect(() => {
    if (!slots.some((item) => item.id === slot)) setSlot("express");
  }, [slots, slot]);

  const errors = useMemo<Errors>(() => {
    const next: Errors = {};
    if (!name.trim()) next.name = "Please enter the name for this delivery.";
    if (!normalizePhone(phone)) next.phone = "Enter a valid 10-digit Indian mobile number.";
    if (address.trim().length < 5) next.address = "Enter the house / site address (at least 5 characters).";
    if (!/^\d{6}$/.test(pincode)) next.pincode = "Enter a 6-digit pincode.";
    else if (pinResult && pinResult.status !== "ok") {
      next.pincode =
        pinResult.status === "soon"
          ? pinResult.cityName + " is listed, but delivery is not open there yet."
          : pinResult.status === "invalid"
            ? "Enter a 6-digit pincode we can check."
            : "Sorry, we do not deliver to " + pincode + " yet.";
    }
    if (siteOpen && sitePhone.trim() && !normalizePhone(sitePhone)) next.sitePhone = "Enter a valid 10-digit mobile number for the site contact.";
    if (siteOpen && sitePhone.trim() && !siteName.trim()) next.siteName = "Add the site contact's name.";
    return next;
  }, [name, phone, address, pincode, pinResult, siteOpen, siteName, sitePhone]);

  const showError = (key: keyof Errors) => ((touched[key] || submitted) && errors[key] ? errors[key] : null);
  const touch = (key: string) => setTouched((prev) => ({ ...prev, [key]: true }));

  function applyCoupon() {
    const code = coupon.trim().toUpperCase();
    if (!code) {
      setCouponMessage({ ok: false, text: "Enter a coupon code." });
      return;
    }
    setCouponMessage(null);
    setCouponTick((tick) => tick + 1);
    setAppliedCoupon(code);
  }

  function removeCoupon() {
    setAppliedCoupon("");
    setCoupon("");
    setCouponMessage(null);
  }

  async function place() {
    setSubmitted(true);
    if (!ordersOpen || !pinResult || pinResult.status !== "ok") return;
    if (Object.keys(errors).length) {
      setMessage("Please fix the highlighted fields.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.placeOrder({
        name: name.trim(),
        phone: normalizePhone(phone) ?? phone,
        address: address.trim(),
        area: area.trim(),
        landmark: landmark.trim(),
        pincode: pinResult.code,
        coupon: appliedCoupon,
        citySlug: pinResult.citySlug,
        addressType,
        deliverySlot: slot,
        deliveryInstructions: instructions,
        deliveryNote: note.trim(),
        note: note.trim(),
        siteContact: siteOpen && (siteName.trim() || sitePhone.trim()) ? { name: siteName.trim(), phone: normalizePhone(sitePhone) ?? "" } : null,
        paymentMethod: "cod",
      });
      setMessage(result.ok ? "Order " + result.number + " placed." : result.message);
    } catch (cause) {
      setMessage(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  const load = cartLoad(lines);
  const money = quote?.quote ?? null;
  const itemCount = lines.reduce((sum, line) => sum + line.qty, 0);

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={Platform.OS === "ios" ? 96 : 0}>
      <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {!ordersOpen ? (
          <Banner>
            <Text style={styles.bannerTitle}>Ordering is paused</Text>
            <Muted>{quote?.closedMessage || orderMessage}</Muted>
            <Muted>You can fill in everything and check the bill. Place order stays locked, and nothing is sent to the store.</Muted>
          </Banner>
        ) : null}

        {/* Delivery address */}
        <Section step={1} title="Delivery address" subtitle={"Delivering in " + city.name}>
          <Text style={styles.label}>Address type</Text>
          <View style={styles.chipRow}>
            {ADDRESS_TYPES.map((item) => (
              <Chip key={item.code} label={item.label} selected={addressType === item.code} onPress={() => setAddressType(item.code)} />
            ))}
          </View>
          <Input label="Full name" value={name} onChangeText={setName} onBlur={() => touch("name")} placeholder="Name of the person ordering" error={showError("name")} autoCapitalize="words" />
          <Input
            label="Mobile number"
            value={phone}
            onChangeText={(value) => setPhone(value.replace(/[^\d+ ]/g, "").slice(0, 14))}
            onBlur={() => touch("phone")}
            placeholder="10-digit mobile"
            keyboardType="phone-pad"
            error={showError("phone")}
            prefix="+91"
          />
          <Input
            label={addressType === "site" ? "Site address" : "House / flat address"}
            value={address}
            onChangeText={setAddress}
            onBlur={() => touch("address")}
            placeholder={addressType === "site" ? "Site name, plot / gate number, street" : "House / flat no., building, street"}
            error={showError("address")}
          />
          <Input label="Area / address line 2 (optional)" value={area} onChangeText={setArea} placeholder="Colony, sector, road" />
          <Input label="Landmark (optional)" value={landmark} onChangeText={setLandmark} placeholder="Near temple, school, petrol pump" />
          <Input
            label="Pincode"
            value={pincode}
            onChangeText={(value) => void onPincodeChange(value)}
            onBlur={() => touch("pincode")}
            placeholder="6-digit pincode"
            keyboardType="number-pad"
            maxLength={6}
            error={showError("pincode")}
          />
          {pinBusy ? <Muted>Checking pincode…</Muted> : null}
          {!pinBusy && pinResult?.status === "ok" ? (
            <View style={styles.okPill}>
              <Text style={styles.okText}>
                ✓ We deliver to {pinResult.code}, {pinResult.cityName}. Aim: {pinResult.timing}.
              </Text>
            </View>
          ) : null}
          {!pinBusy && !pincode ? (
            <Pressable onPress={() => router.push("/city")}>
              <Text style={styles.link}>Choose city & pincode</Text>
            </Pressable>
          ) : null}
        </Section>

        {/* Delivery slot */}
        <Section step={2} title="Delivery slot" subtitle="Pick Express or a time that suits your site">
          <View style={styles.slotList}>
            {slots.map((item) => {
              const selected = slot === item.id;
              return (
                <Pressable key={item.id} onPress={() => setSlot(item.id)} accessibilityRole="radio" accessibilityState={{ selected }} style={[styles.slot, selected ? styles.slotSelected : null]}>
                  <View style={[styles.radio, selected ? styles.radioSelected : null]}>{selected ? <View style={styles.radioDot} /> : null}</View>
                  <View style={styles.slotText}>
                    <Text style={styles.slotLabel}>{item.label}</Text>
                    <Text style={styles.slotDetail}>{item.detail}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Section>

        {/* Delivery instructions */}
        <Section step={3} title="Delivery instructions" subtitle="Select all that apply. The rider will see these.">
          <View style={styles.chipRow}>
            {DELIVERY_INSTRUCTIONS.map((item) => (
              <Chip
                key={item.code}
                label={item.label}
                selected={instructions.includes(item.code)}
                onPress={() => setInstructions((prev) => toggleDeliveryInstruction(prev, item.code))}
                multi
              />
            ))}
          </View>
          {instructions.length ? (
            <Muted>
              {instructions.length} selected
              {instructions
                .map((code) => DELIVERY_INSTRUCTIONS.find((item) => item.code === code)?.hint)
                .filter(Boolean)
                .map((hint) => " · " + hint)
                .join("")}
            </Muted>
          ) : null}
          <View style={styles.field}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>Other instructions (optional)</Text>
              <Text style={styles.counter}>
                {note.length}/{DELIVERY_NOTE_MAX}
              </Text>
            </View>
            <TextInput
              value={note}
              onChangeText={(value) => setNote(value.slice(0, DELIVERY_NOTE_MAX))}
              placeholder="e.g. Gate is on the back lane, floor 2, call the mason"
              placeholderTextColor={colors.steel}
              multiline
              maxLength={DELIVERY_NOTE_MAX}
              style={[styles.input, styles.inputMulti]}
            />
          </View>
          <Pressable onPress={() => setSiteOpen((open) => !open)} style={styles.toggleRow} accessibilityRole="button">
            <View style={[styles.checkbox, siteOpen ? styles.checkboxOn : null]}>{siteOpen ? <Text style={styles.checkboxTick}>✓</Text> : null}</View>
            <Text style={styles.toggleText}>Site contact is different from me</Text>
          </Pressable>
          {siteOpen ? (
            <>
              <Input label="Site contact person name" value={siteName} onChangeText={setSiteName} onBlur={() => touch("siteName")} placeholder="Supervisor / mason / family member" error={showError("siteName")} autoCapitalize="words" />
              <Input
                label="Site contact phone"
                value={sitePhone}
                onChangeText={(value) => setSitePhone(value.replace(/[^\d+ ]/g, "").slice(0, 14))}
                onBlur={() => touch("sitePhone")}
                placeholder="10-digit mobile"
                keyboardType="phone-pad"
                error={showError("sitePhone")}
                prefix="+91"
              />
            </>
          ) : null}
        </Section>

        {/* Payment */}
        <Section step={4} title="Payment" subtitle="Pay when the material reaches you">
          <View style={[styles.payRow, styles.payRowSelected]}>
            <View style={[styles.radio, styles.radioSelected]}>
              <View style={styles.radioDot} />
            </View>
            <View style={styles.slotText}>
              <Text style={styles.slotLabel}>Cash on delivery</Text>
              <Text style={styles.slotDetail}>Cash or UPI to the rider at delivery</Text>
            </View>
          </View>
          {[
            ["UPI / cards", "Online payment"],
            ["Khata (credit account)", "For regular contractors"],
          ].map(([label, detail]) => (
            <View key={label} style={[styles.payRow, styles.payRowDisabled]}>
              <View style={styles.radio} />
              <View style={styles.slotText}>
                <Text style={[styles.slotLabel, styles.disabledText]}>{label}</Text>
                <Text style={styles.slotDetail}>{detail}</Text>
              </View>
              <View style={styles.soon}>
                <Text style={styles.soonText}>Coming soon</Text>
              </View>
            </View>
          ))}
        </Section>

        {/* Coupon */}
        <Section step={5} title="Coupon">
          {appliedCoupon && money && money.discountPaise > 0 ? (
            <View style={styles.couponApplied}>
              <Text style={styles.okText}>✓ {appliedCoupon} applied</Text>
              <Pressable onPress={removeCoupon} hitSlop={8}>
                <Text style={styles.link}>Remove</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.couponRow}>
              <TextInput
                value={coupon}
                onChangeText={setCoupon}
                placeholder="Enter coupon code"
                placeholderTextColor={colors.steel}
                autoCapitalize="characters"
                autoCorrect={false}
                style={[styles.input, styles.couponInput]}
              />
              <Pressable onPress={applyCoupon} style={styles.applyBtn} accessibilityRole="button">
                <Text style={styles.applyText}>Apply</Text>
              </Pressable>
            </View>
          )}
          {couponMessage ? <Text style={couponMessage.ok ? styles.okText : styles.errorText}>{couponMessage.text}</Text> : null}
          {!appliedCoupon ? <Muted>Try WELCOME10 for 10% off.</Muted> : null}
        </Section>

        {/* Order summary */}
        <Section step={6} title="Order summary" subtitle={itemCount ? itemCount + (itemCount === 1 ? " item" : " items") : undefined}>
          {lines.length ? (
            <View style={styles.items}>
              {lines.map((line) => (
                <View key={line.itemId} style={styles.itemRow}>
                  <ProductImage uri={line.image} size={44} />
                  <View style={styles.itemText}>
                    <Text style={styles.itemName} numberOfLines={2}>
                      {line.name}
                    </Text>
                    <Text style={styles.slotDetail}>
                      {line.variantName} · Qty {line.qty}
                    </Text>
                  </View>
                  <Text style={styles.itemPrice}>{formatPaise(line.unitPaise * line.qty)}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Muted>Your cart is empty. Add material before checkout.</Muted>
          )}
          {money ? (
            <View style={styles.bill}>
              <BillRow label="Item subtotal" value={formatPaise(money.subtotalPaise)} />
              {money.discountPaise > 0 ? <BillRow label={"Coupon discount" + (appliedCoupon ? " (" + appliedCoupon + ")" : "")} value={"− " + formatPaise(money.discountPaise)} good /> : null}
              <BillRow label="Delivery fee" value={money.deliveryPaise === 0 ? "FREE" : formatPaise(money.deliveryPaise)} good={money.deliveryPaise === 0} />
              <View style={styles.divider} />
              <BillRow label="Total" value={formatPaise(money.totalPaise)} bold />
              <Text style={styles.slotDetail}>Includes GST of {formatPaise(money.taxPaise)}.</Text>
              {lines.length ? (
                <Text style={styles.slotDetail}>
                  {load.kg > 0 ? "Load " : ""}{loadLabel(load.kg, load.estimated)}
                </Text>
              ) : null}
            </View>
          ) : (
            <Muted>{quoteBusy ? "Calculating your bill…" : quote?.error || (!pinOk ? "Enter a serviceable pincode to see the bill." : "Add items to see the bill.")}</Muted>
          )}
        </Section>

        {message ? <Text style={styles.message}>{message}</Text> : null}
      </ScrollView>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.bottomTotal}>
          <Text style={styles.bottomAmount} numberOfLines={1}>
            {money ? formatPaise(money.totalPaise) : "—"}
          </Text>
          <Text style={styles.slotDetail} numberOfLines={1}>
            {money ? "Total incl. GST · COD" : "Total"}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={!ordersOpen || busy || !money}
          onPress={() => void place()}
          style={[styles.placeBtn, !ordersOpen || busy || !money ? styles.placeBtnDisabled : null]}
        >
          <Text style={styles.placeText} numberOfLines={1}>
            {ordersOpen ? (busy ? "Placing…" : "Place COD order") : "Ordering paused"}
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

function Section({ step, title, subtitle, children }: { step: number; title: string; subtitle?: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <View style={styles.sectionHead}>
        <View style={styles.step}>
          <Text style={styles.stepText}>{step}</Text>
        </View>
        <View style={styles.slotText}>
          <Text style={styles.sectionTitle}>{title}</Text>
          {subtitle ? <Text style={styles.slotDetail}>{subtitle}</Text> : null}
        </View>
      </View>
      {children}
    </View>
  );
}

function Chip({ label, selected, onPress, multi = false }: { label: string; selected: boolean; onPress: () => void; multi?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={multi ? "checkbox" : "radio"}
      accessibilityState={multi ? { checked: selected } : { selected }}
      style={[styles.chip, selected ? styles.chipSelected : null]}
    >
      {multi && selected ? <Text style={styles.chipTick}>✓ </Text> : null}
      <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]}>{label}</Text>
    </Pressable>
  );
}

function Input({
  label,
  value,
  onChangeText,
  onBlur,
  placeholder,
  keyboardType,
  maxLength,
  error,
  prefix,
  autoCapitalize = "sentences",
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  keyboardType?: "default" | "number-pad" | "phone-pad";
  maxLength?: number;
  error?: string | null;
  prefix?: string;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputWrap, error ? styles.inputError : null]}>
        {prefix ? <Text style={styles.prefix}>{prefix}</Text> : null}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onBlur={onBlur}
          placeholder={placeholder}
          placeholderTextColor={colors.steel}
          keyboardType={keyboardType}
          maxLength={maxLength}
          autoCapitalize={autoCapitalize}
          style={styles.inputInner}
        />
      </View>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
}

function BillRow({ label, value, bold = false, good = false }: { label: string; value: string; bold?: boolean; good?: boolean }) {
  return (
    <View style={styles.billRow}>
      <Text style={[styles.billLabel, bold ? styles.billBold : null]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.billValue, bold ? styles.billBold : null, good ? styles.billGood : null]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  content: { padding: 14, gap: 12, paddingBottom: 24 },
  card: { backgroundColor: colors.card, borderRadius: radii.card, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 12 },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  step: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.mint, alignItems: "center", justifyContent: "center" },
  stepText: { color: colors.teal, fontWeight: "800", fontSize: 13 },
  sectionTitle: { color: colors.ink, fontWeight: "800", fontSize: 17 },
  bannerTitle: { color: colors.ink, fontWeight: "800" },
  field: { gap: 6 },
  labelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  label: { color: colors.ink, fontWeight: "700", fontSize: 13 },
  counter: { color: colors.steel, fontSize: 12 },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 46,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.control,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
  },
  inputError: { borderColor: colors.coral },
  prefix: { color: colors.steel, fontSize: 16, marginRight: 8, fontWeight: "600" },
  inputInner: { flex: 1, minHeight: 44, color: colors.ink, fontSize: 16, paddingVertical: 8 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.control,
    paddingHorizontal: 12,
    backgroundColor: colors.white,
    color: colors.ink,
    fontSize: 16,
  },
  inputMulti: { minHeight: 84, paddingTop: 12, textAlignVertical: "top" },
  errorText: { color: colors.coralDark, fontSize: 12, fontWeight: "600" },
  okPill: { backgroundColor: colors.mint, borderRadius: radii.control, paddingHorizontal: 10, paddingVertical: 8 },
  okText: { color: colors.teal, fontWeight: "700", fontSize: 13 },
  link: { color: colors.teal, fontWeight: "700", fontSize: 13 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
    borderRadius: radii.chip,
    paddingHorizontal: 12,
    paddingVertical: 9,
    maxWidth: "100%",
  },
  chipSelected: { borderColor: colors.teal, backgroundColor: colors.mint },
  chipText: { color: colors.ink, fontSize: 14, fontWeight: "600", flexShrink: 1 },
  chipTextSelected: { color: colors.tealDark, fontWeight: "700" },
  chipTick: { color: colors.tealDark, fontWeight: "800", fontSize: 13 },
  slotList: { gap: 8 },
  slot: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: colors.line, borderRadius: radii.control, padding: 12 },
  slotSelected: { borderColor: colors.teal, backgroundColor: colors.mint },
  slotText: { flex: 1, minWidth: 0 },
  slotLabel: { color: colors.ink, fontWeight: "700", fontSize: 15 },
  slotDetail: { color: colors.steel, fontSize: 12, lineHeight: 17 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.steel, alignItems: "center", justifyContent: "center" },
  radioSelected: { borderColor: colors.teal },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.teal },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.steel, alignItems: "center", justifyContent: "center" },
  checkboxOn: { borderColor: colors.teal, backgroundColor: colors.teal },
  checkboxTick: { color: colors.white, fontSize: 13, fontWeight: "800" },
  toggleText: { color: colors.ink, fontWeight: "600", fontSize: 14, flexShrink: 1 },
  payRow: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: colors.line, borderRadius: radii.control, padding: 12 },
  payRowSelected: { borderColor: colors.teal, backgroundColor: colors.mint },
  payRowDisabled: { backgroundColor: colors.background },
  disabledText: { color: colors.steel },
  soon: { backgroundColor: colors.line, borderRadius: radii.chip, paddingHorizontal: 8, paddingVertical: 3 },
  soonText: { color: colors.steel, fontSize: 11, fontWeight: "700" },
  couponRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  couponInput: { flex: 1, minWidth: 0 },
  applyBtn: { minHeight: 46, paddingHorizontal: 18, borderRadius: radii.control, backgroundColor: colors.teal, alignItems: "center", justifyContent: "center" },
  applyText: { color: colors.white, fontWeight: "800", fontSize: 15 },
  couponApplied: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: colors.mint, borderRadius: radii.control, padding: 12 },
  items: { gap: 10 },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  itemText: { flex: 1, minWidth: 0 },
  itemName: { color: colors.ink, fontWeight: "600", fontSize: 14 },
  itemPrice: { color: colors.ink, fontWeight: "700", fontSize: 14 },
  bill: { gap: 6, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10 },
  billRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  billLabel: { color: colors.steel, fontSize: 14, flexShrink: 1 },
  billValue: { color: colors.ink, fontSize: 14, fontWeight: "600" },
  billBold: { color: colors.ink, fontWeight: "800", fontSize: 17 },
  billGood: { color: colors.teal, fontWeight: "700" },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: 2 },
  message: { color: colors.coralDark, fontWeight: "600", textAlign: "center" },
  bottomBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  bottomTotal: { flex: 1, minWidth: 0 },
  bottomAmount: { color: colors.ink, fontWeight: "800", fontSize: 19 },
  placeBtn: { minHeight: 50, minWidth: 150, paddingHorizontal: 18, borderRadius: radii.control, backgroundColor: colors.coral, alignItems: "center", justifyContent: "center" },
  placeBtnDisabled: { backgroundColor: colors.steel, opacity: 0.7 },
  placeText: { color: colors.white, fontWeight: "800", fontSize: 16 },
});
