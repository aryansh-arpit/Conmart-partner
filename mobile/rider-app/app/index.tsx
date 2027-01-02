import { formatWeight, vehicleLabel, type RiderJob } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { api } from "@/src/api";
import { useRider } from "@/src/session";
import { Badge, Button, Card, Loading, Muted, Screen, errorText } from "@/src/ui";

export default function ShiftScreen() {
  const { rider, ready, setRider, signOut } = useRider();
  const router = useRouter();
  const [orders, setOrders] = useState<RiderJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!rider) return;
    void api
      .riderOrders()
      .then((next) => {
        setOrders(next);
        setError(null);
      })
      .catch((cause: unknown) => setError(errorText(cause)));
  }, [rider]);

  useFocusEffect(load);

  if (!ready) return <Loading />;
  if (!rider) return <Redirect href="/login" />;

  async function toggle(online: boolean) {
    setBusy(true);
    try {
      setRider(await api.setRiderAvailability(online));
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Card>
        <Text style={{ color: colors.teal, fontWeight: "800" }}>{rider.online ? "Online" : "Offline"}</Text>
        <Text style={{ color: colors.ink, fontSize: 20, fontWeight: "800" }}>{rider.name}</Text>
        <Muted>
          {vehicleLabel(rider.vehicleType)} · up to {formatWeight(rider.maxLoadKg)}
          {rider.cityId != null ? ` · city ${rider.cityId}` : ""}
        </Muted>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ color: colors.ink, fontWeight: "700" }}>{rider.online ? "Accepting orders" : "Off shift"}</Text>
          <Switch value={rider.online} disabled={busy} onValueChange={(value) => void toggle(value)} trackColor={{ true: colors.teal, false: colors.line }} />
        </View>
      </Card>
      <Text style={{ color: colors.ink, fontWeight: "800", fontSize: 18 }}>Assigned orders</Text>
      {error ? <Muted>{error}</Muted> : null}
      {!orders.length ? <Muted>No orders on this shift yet.</Muted> : null}
      {orders.map((order) => (
        <Pressable key={order.id} onPress={() => router.push({ pathname: "/order/[id]", params: { id: String(order.id) } })}>
          <Card>
            <Text style={{ color: colors.ink, fontWeight: "800" }}>{order.number}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Badge label={order.deliveryStatus.replaceAll("_", " ")} />
              <Badge label={`${formatWeight(order.loadGrams / 1000)} · ${vehicleLabel(order.vehicleClass)}`} tone="coral" />
              <Badge label={order.fits ? "Fits your vehicle" : `Needs ${vehicleLabel(order.vehicleClass)}`} tone={order.fits ? "teal" : "coral"} />
            </View>
            <Muted>{order.dropAddress}</Muted>
            <Muted>Pickup {order.pickupName}</Muted>
          </Card>
        </Pressable>
      ))}
      <Button label="Log out" tone="ghost" onPress={() => void signOut()} />
    </Screen>
  );
}
