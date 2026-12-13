import { formatPaise, vehicleLabel, type CustomerOrder } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { api } from "@/src/api";
import { Badge, Card, Loading, Muted, Screen, errorText, param } from "@/src/ui";

export default function TrackScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = param(params.id);
  const [order, setOrder] = useState<CustomerOrder | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void api
      .getOrder(id)
      .then((next) => {
        if (!active) return;
        setOrder(next);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (active) setError(errorText(cause));
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (!order && !error) return <Loading />;
  if (!order) {
    return (
      <Screen>
        <Muted>{error}</Muted>
      </Screen>
    );
  }

  const current = order.timeline.findIndex((step) => step.status === order.status);

  return (
    <Screen>
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>{order.number}</Text>
      <Badge label={order.status.replaceAll("_", " ")} />
      {order.sample ? <Muted>Sample order so tracking works before the orders API is live.</Muted> : null}
      <Muted>{order.addressLine}</Muted>
      <Card>
        {order.timeline.map((step, index) => (
          <View key={step.status} style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, marginTop: 4, backgroundColor: index <= current ? colors.teal : colors.line }} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.ink, fontWeight: index === current ? "800" : "500" }}>{step.label}</Text>
              <Muted>{new Date(step.at).toLocaleString("en-IN")}</Muted>
            </View>
          </View>
        ))}
      </Card>
      <Card>
        <Text style={{ color: colors.ink, fontWeight: "800" }}>Rider</Text>
        {order.rider ? (
          <>
            <Muted>
              {order.rider.name} · {vehicleLabel(order.rider.vehicle)}
            </Muted>
            <Text style={{ color: colors.ink, fontWeight: "700" }}>
              {order.rider.etaMinutes != null ? `ETA aim ${order.rider.etaMinutes} minutes` : "Delivered"}
            </Text>
            {order.rider.lat != null && order.rider.lon != null ? (
              <Muted>
                Last shared point {order.rider.lat.toFixed(4)}, {order.rider.lon.toFixed(4)}
                {order.rider.updatedAt ? ` · ${new Date(order.rider.updatedAt).toLocaleTimeString("en-IN")}` : ""}
              </Muted>
            ) : (
              <Muted>Location appears here once the rider is out for delivery.</Muted>
            )}
          </>
        ) : (
          <Muted>A rider is assigned closer to dispatch.</Muted>
        )}
      </Card>
      {order.deliveryOtp ? (
        <Card>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Delivery code {order.deliveryOtp}</Text>
          <Muted>Share this 4-digit code with the rider at the door. It is the proof of delivery.</Muted>
        </Card>
      ) : null}
      <Card>
        {order.items.map((item) => (
          <Text key={item.title} style={{ color: colors.ink }}>
            {item.qty} {item.unit} · {item.title} · {formatPaise(item.unitPricePaise * item.qty)}
          </Text>
        ))}
        <Text style={{ color: colors.ink, fontWeight: "800" }}>Total {formatPaise(order.totalPaise)}</Text>
      </Card>
    </Screen>
  );
}
