import { formatPaise, type CustomerOrder } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Text } from "react-native";
import { api } from "@/src/api";
import { useSession } from "@/src/session";
import { Badge, Button, Card, Loading, Muted, Screen, errorText } from "@/src/ui";

export default function OrdersScreen() {
  const { customer, ready } = useSession();
  const router = useRouter();
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!customer) {
      setOrders([]);
      return;
    }
    setLoading(true);
    void api
      .listOrders()
      .then((next) => {
        setOrders(next);
        setError(null);
      })
      .catch((cause: unknown) => setError(errorText(cause)))
      .finally(() => setLoading(false));
  }, [customer]);

  useFocusEffect(load);

  if (!ready) return <Loading />;
  if (!customer) {
    return (
      <Screen>
        <Card>
          <Text style={{ color: colors.ink, fontWeight: "800", fontSize: 18 }}>Login with OTP</Text>
          <Muted>Orders stay on your phone number. Guest checkout can wait until ordering is turned on.</Muted>
          <Button label="Continue with phone" onPress={() => router.push("/login")} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Muted>Signed in as {customer.phone}</Muted>
      {loading ? <Loading /> : null}
      {error ? <Muted>{error}</Muted> : null}
      {!loading && !orders.length ? <Muted>No orders on this number yet.</Muted> : null}
      {orders.map((order) => (
        <Pressable key={order.id} onPress={() => router.push({ pathname: "/orders/[id]", params: { id: order.id } })}>
          <Card>
            <Text style={{ color: colors.ink, fontWeight: "800" }}>{order.number}</Text>
            <Badge label={order.status.replaceAll("_", " ")} />
            {order.sample ? <Badge label="Sample, while the orders API is offline" tone="steel" /> : null}
            <Muted>{formatPaise(order.totalPaise)}</Muted>
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}
