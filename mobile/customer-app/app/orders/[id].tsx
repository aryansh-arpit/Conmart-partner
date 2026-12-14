import { BottomNav } from "@/src/nav";
import { addressTypeLabel, deliveryInstructionLabel, deliverySlotLabel, vehicleLabel, type TrackPayload } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { api } from "@/src/api";
import { Badge, Card, Loading, Muted, Screen, errorText, param } from "@/src/ui";

export default function TrackScreen() {
  const params = useLocalSearchParams<{ id?: string; token?: string }>();
  const id = Number(param(params.id));
  const token = param(params.token);
  const [order, setOrder] = useState<TrackPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!Number.isFinite(id) || id <= 0) {
      setError("That order is missing.");
      return;
    }
    let active = true;
    void api
      .track(id, token)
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
  }, [id, token]);

  if (!order && !error) return <Loading />;
  if (!order) {
    return (
      <Screen>
        <Muted>{error}</Muted>
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1 }}>
    <Screen>
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>{order.number}</Text>
      <Badge label={(order.deliveryStatus || order.status).replaceAll("_", " ")} />
      <Muted>{order.cityName}</Muted>
      <Card>
        {order.timeline.map((step, index) => (
          <View key={`${step.status}-${step.at}-${index}`} style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, marginTop: 4, backgroundColor: colors.teal }} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.ink, fontWeight: "700" }}>{step.status.replaceAll("_", " ")}</Text>
              {step.note ? <Muted>{step.note}</Muted> : null}
              <Muted>{new Date(step.at).toLocaleString("en-IN")}</Muted>
            </View>
          </View>
        ))}
      </Card>
      <Card>
        <Text style={{ color: colors.ink, fontWeight: "800" }}>Rider</Text>
        {order.riderName ? (
          <>
            <Muted>
              {order.riderName}
              {order.vehicleType ? ` · ${vehicleLabel(order.vehicleType)}` : ""}
            </Muted>
            <Text style={{ color: colors.ink, fontWeight: "700" }}>
              {order.etaMinutes != null ? `ETA aim ${order.etaMinutes} minutes` : order.deliveryStatus}
            </Text>
            {order.location ? (
              <Muted>
                Last shared point {order.location.lat.toFixed(4)}, {order.location.lon.toFixed(4)} · {new Date(order.location.updatedAt).toLocaleTimeString("en-IN")}
              </Muted>
            ) : (
              <Muted>Location appears here once the rider shares a GPS ping.</Muted>
            )}
          </>
        ) : (
          <Muted>A rider is assigned closer to dispatch.</Muted>
        )}
        {order.vehicleClass ? <Muted>Load class {vehicleLabel(order.vehicleClass)}</Muted> : null}
      </Card>
      {order.delivery ? (
        <Card>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Delivery preferences</Text>
          {order.delivery.addressType ? <Muted>Address type: {addressTypeLabel(order.delivery.addressType)}</Muted> : null}
          {order.delivery.deliverySlot ? <Muted>Slot: {deliverySlotLabel(order.delivery.deliverySlot)}</Muted> : null}
          {order.delivery.deliveryInstructions.length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {order.delivery.deliveryInstructions.map((code) => (
                <Badge key={code} label={deliveryInstructionLabel(code)} />
              ))}
            </View>
          ) : (
            <Muted>No special instructions.</Muted>
          )}
          {order.delivery.deliveryNote ? <Muted>Note: {order.delivery.deliveryNote}</Muted> : null}
          {order.delivery.siteContact ? (
            <Muted>
              Site contact: {order.delivery.siteContact.name || "—"}
              {order.delivery.siteContact.phone ? " · " + order.delivery.siteContact.phone : ""}
            </Muted>
          ) : null}
          <Muted>Payment: Cash on delivery</Muted>
        </Card>
      ) : null}
      {order.deliveryOtp ? (
        <Card>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Delivery code {order.deliveryOtp}</Text>
          <Muted>The live track payload does not include this code yet. It is shown only while the orders API is on the local fallback.</Muted>
        </Card>
      ) : null}
      {order.pod ? (
        <Card>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Delivered to {order.pod.recipient}</Text>
          {order.pod.note ? <Muted>{order.pod.note}</Muted> : null}
        </Card>
      ) : null}
      {order.failureReason ? <Muted>Failed: {order.failureReason}</Muted> : null}
      <Muted>Order total is on the orders list. This screen follows GET /api/v1/orders/{order.id}/track.</Muted>
    </Screen>
    <BottomNav active="orders" />
    </View>
  );
}
