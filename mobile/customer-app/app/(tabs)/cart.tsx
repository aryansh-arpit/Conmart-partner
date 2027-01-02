import { formatPaise, cartLoad, loadLabel } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Banner, Button, Card, Muted, Screen, errorText, ProductImage, QtyStepper } from "@/src/ui";

export default function CartScreen() {
  const { cart, refreshCart, acceptOrders, orderMessage, city } = useSession();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const lines = cart?.lines ?? [];
  const subtotal = lines.reduce((sum, line) => sum + line.unitPaise * line.qty, 0);
  const load = cartLoad(lines);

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
          <View style={{ flexDirection: "row", gap: 12 }}>
            <ProductImage uri={item.image} size={64} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: colors.ink, fontWeight: "700" }} numberOfLines={2}>{item.name}</Text>
              <Muted>{item.variantName} · {formatPaise(item.unitPaise)} each</Muted>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
                <QtyStepper qty={item.qty} onChange={(next) => void change(item.itemId, next)} />
                <Text style={{ color: colors.ink, fontWeight: "800", fontSize: 16 }}>{formatPaise(item.unitPaise * item.qty)}</Text>
              </View>
              <Pressable onPress={() => void change(item.itemId, 0)} hitSlop={6} style={{ alignSelf: "flex-start", marginTop: 2 }}>
                <Text style={{ color: colors.steel, fontSize: 13, fontWeight: "600", textDecorationLine: "underline" }}>Remove</Text>
              </Pressable>
            </View>
          </View>
        </Card>
      ))}
      {lines.length ? (
        <Card>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Subtotal {formatPaise(subtotal)}</Text>
          <Muted>
            {loadLabel(load.kg, load.estimated)}
          </Muted>
          <Muted>Delivery, GST, and coupons are on checkout. Prices include GST.</Muted>
        </Card>
      ) : null}
      {error ? <Muted>{error}</Muted> : null}
      {lines.length ? <Button label="Checkout" onPress={() => router.push("/checkout")} /> : null}
    </Screen>
  );
}
