import { formatPaise, formatWeight, vehicleForLoadKg, vehicleLabel } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Banner, Button, Card, Muted, Screen, errorText } from "@/src/ui";

export default function CartScreen() {
  const { cart, refreshCart, acceptOrders, orderMessage, city } = useSession();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const lines = cart?.lines ?? [];
  const subtotal = lines.reduce((sum, line) => sum + line.unitPaise * line.qty, 0);
  const grams = lines.reduce((sum, line) => sum + line.weightGrams * line.qty, 0);

  async function change(itemId: number, qty: number) {
    setError(null);
    try {
      await api.setCartQty({ city: city.slug, itemId, qty });
      await refreshCart();
    } catch (cause) {
      setError(errorText(cause));
    }
  }

  return (
    <Screen>
      {!acceptOrders ? (
        <Banner>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Ordering is paused</Text>
          <Muted>{orderMessage}</Muted>
        </Banner>
      ) : null}
      {!lines.length ? <Muted>Cart is empty. Add material from a category.</Muted> : null}
      {lines.map((item) => (
        <Card key={item.itemId}>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>{item.name}</Text>
          <Muted>
            {item.variantName} · {formatPaise(item.unitPaise)}
          </Muted>
          <Text style={{ color: colors.ink, fontWeight: "700" }}>{formatPaise(item.unitPaise * item.qty)}</Text>
          <Button label="−" tone="ghost" onPress={() => void change(item.itemId, item.qty - 1)} />
          <Muted>Qty {item.qty}</Muted>
          <Button label="+" tone="ghost" onPress={() => void change(item.itemId, item.qty + 1)} />
          <Button label="Remove" tone="ghost" onPress={() => void change(item.itemId, 0)} />
        </Card>
      ))}
      {lines.length ? (
        <Card>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Subtotal {formatPaise(subtotal)}</Text>
          <Muted>
            {formatWeight(grams / 1000)} · {vehicleLabel(vehicleForLoadKg(grams / 1000))}
          </Muted>
          <Muted>Delivery, GST, and coupons are on checkout. Prices include GST.</Muted>
        </Card>
      ) : null}
      {error ? <Muted>{error}</Muted> : null}
      {lines.length ? <Button label="Checkout" onPress={() => router.push("/checkout")} /> : null}
    </Screen>
  );
}
