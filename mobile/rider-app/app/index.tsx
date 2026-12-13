import {
  cityProfile,
  formatPaise,
  formatWeight,
  vehicleCanCarry,
  vehicleLabel,
  weightClassLabel,
  type RiderOrder,
} from "@conmart/shared";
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
  const [orders, setOrders] = useState<RiderOrder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!rider) return;
    void api
      .listRiderOrders()
      .then((next) => {
        setOrders(next);
        setError(null);
      })
      .catch((cause: unknown) => setError(errorText(cause)));
  }, [rider]);

  useFocusEffect(load);

  if (!ready) return <Loading />;
  if (!rider) return <Redirect href="/login" />;

  const city = cityProfile(rider.citySlug);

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
          {vehicleLabel(rider.vehicle)} · up to {formatWeight(rider.loadCapacityKg)} · {city.name}
        </Muted>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ color: colors.ink, fontWeight: "700" }}>{rider.online ? "Accepting orders" : "Off shift"}</Text>
          <Switch value={rider.online} disabled={busy} onValueChange={(value) => void toggle(value)} trackColor={{ true: colors.teal, false: colors.line }} />
        </View>
      </Card>
      <Text style={{ color: colors.ink, fontWeight: "800", fontSize: 18 }}>Assigned orders</Text>
      {error ? <Muted>{error}</Muted> : null}
      {!orders.length ? <Muted>No orders on this shift yet.</Muted> : null}
      {orders.map((order) => {
        const fits = vehicleCanCarry(rider.vehicle, order.vehicleClass);
        return (
          <Pressable key={order.id} onPress={() => router.push({ pathname: "/order/[id]", params: { id: order.id } })}>
            <Card>
              <Text style={{ color: colors.ink, fontWeight: "800" }}>{order.number}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <Badge label={order.status.replaceAll("_", " ")} />
                <Badge label={`${weightClassLabel(order.weightClass)} · ${formatWeight(order.totalWeightKg)}`} tone="coral" />
                <Badge label={fits ? vehicleLabel(order.vehicleClass) : `Needs ${vehicleLabel(order.vehicleClass)}`} tone={fits ? "teal" : "coral"} />
              </View>
              <Muted>{order.addressLine}</Muted>
              <Muted>
                {order.paymentMethod.toUpperCase()}
                {order.codAmountPaise != null ? ` · collect ${formatPaise(order.codAmountPaise)}` : ""}
              </Muted>
            </Card>
          </Pressable>
        );
      })}
      <Button label="Log out" tone="ghost" onPress={() => void signOut()} />
    </Screen>
  );
}
