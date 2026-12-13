import { formatPaise, formatWeight, vehicleClassForKg, vehicleLabel, weightClass, weightClassLabel } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Banner, Button, Card, Muted, Screen, errorText } from "@/src/ui";

export default function CartScreen() {
  const { cart, refreshCart, acceptOrders, orderMessage } = useSession();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const items = cart?.items ?? [];
  const weight = cart?.totalWeightKg ?? 0;

  async function change(id: string, qty: number) {
    setError(null);
    try {
      await api.updateCartItem(id, qty);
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
      {!items.length ? <Muted>Cart is empty. Add material from a category.</Muted> : null}
      {items.map((item) => (
        <Card key={item.id}>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>{item.title}</Text>
          <Muted>
            {item.variantName} · {formatPaise(item.unitPricePaise)} / {item.unit}
          </Muted>
          <Text style={{ color: colors.ink, fontWeight: "700" }}>{formatPaise(item.unitPricePaise * item.qty)}</Text>
          <Button label="−" tone="ghost" onPress={() => void change(item.id, item.qty - 1)} />
          <Muted>Qty {item.qty}</Muted>
          <Button label="+" tone="ghost" onPress={() => void change(item.id, item.qty + 1)} />
          <Button label="Remove" tone="ghost" onPress={() => void change(item.id, 0)} />
        </Card>
      ))}
      {items.length ? (
        <Card>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Subtotal {formatPaise(cart?.subtotalPaise ?? 0)}</Text>
          <Muted>
            {formatWeight(weight)} · {weightClassLabel(weightClass(weight))} · {vehicleLabel(vehicleClassForKg(weight))}
          </Muted>
          <Muted>Delivery, GST, and coupons are on checkout. Prices include GST.</Muted>
        </Card>
      ) : null}
      {error ? <Muted>{error}</Muted> : null}
      {items.length ? <Button label="Checkout" onPress={() => router.push("/checkout")} /> : null}
    </Screen>
  );
}
