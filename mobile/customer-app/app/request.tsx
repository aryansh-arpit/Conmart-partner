import { formatPaise, type CustomQuote } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { BottomNav } from "@/src/nav";
import { Banner, Button, Card, Field, Muted, Screen, errorText, param } from "@/src/ui";

export default function RequestScreen() {
  const params = useLocalSearchParams<{ slug?: string; item?: string }>();
  const { acceptOrders, orderMessage } = useSession();
  const [slug, setSlug] = useState(param(params.slug));
  const [rate, setRate] = useState("");
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [length, setLength] = useState("");
  const [sides, setSides] = useState("");
  const [quote, setQuote] = useState<CustomQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      setQuote(
        await api.customQuote({
          slug: slug.trim(),
          rate: rate.trim(),
          width: Number(width) || 0,
          height: Number(height) || 0,
          length: Number(length) || 0,
          sides: sides.trim(),
        }),
      );
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ flex: 1 }}>
    <Screen>
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>Custom size quote</Text>
      <Muted>
        {param(params.item) ? `${param(params.item)}. ` : ""}
        The Phase 2 quote uses the product slug, a rate code, and size in feet. It does not place an order.
      </Muted>
      {!acceptOrders ? (
        <Banner>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Ordering is paused</Text>
          <Muted>{orderMessage} Saving a custom order stays locked with acceptOrders.</Muted>
        </Banner>
      ) : null}
      <Field label="Product slug" value={slug} onChangeText={setSlug} autoCapitalize="none" placeholder="custom-door-slug" />
      <Field label="Rate code" value={rate} onChangeText={setRate} autoCapitalize="none" placeholder="Optional. The server uses the first rate if this is empty." />
      <Field label="Width (ft)" value={width} onChangeText={setWidth} keyboardType="number-pad" />
      <Field label="Height (ft)" value={height} onChangeText={setHeight} keyboardType="number-pad" />
      <Field label="Length (ft)" value={length} onChangeText={setLength} keyboardType="number-pad" />
      <Field label="Sides" value={sides} onChangeText={setSides} placeholder="3 or 4 for a frame" />
      {error ? <Muted>{error}</Muted> : null}
      <Button label={busy ? "Pricing…" : "Get quote"} onPress={() => void submit()} disabled={busy} />
      {quote ? (
        <Card>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>{quote.product}</Text>
          <Muted>
            {quote.rate} · {quote.measure}
          </Muted>
          {quote.priced.ok ? (
            <Text style={{ color: colors.ink, fontWeight: "800" }}>{formatPaise(quote.priced.totalPaise)}</Text>
          ) : (
            <Muted>{quote.priced.error}</Muted>
          )}
          {quote.closedMessage ? <Muted>{quote.closedMessage}</Muted> : null}
        </Card>
      ) : null}
    </Screen>
    <BottomNav />
    </View>
  );
}
