import { formatQty, formatWeight, vehicleCanCarry, vehicleLabel, weightClassLabel, type RiderOrder, type RiderStatus } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { api } from "@/src/api";
import { useRider } from "@/src/session";
import { useDeliveryTracking } from "@/src/useDeliveryTracking";
import { Badge, Button, Card, Field, Loading, Muted, Screen, errorText, param } from "@/src/ui";

const NEXT: Partial<Record<RiderStatus, { status: RiderStatus; label: string }>> = {
  ASSIGNED: { status: "ACCEPTED", label: "Accept order" },
  ACCEPTED: { status: "PICKED_UP", label: "Mark picked up" },
  PICKED_UP: { status: "OUT_FOR_DELIVERY", label: "Start delivery" },
};

const FAIL_REASONS = ["Customer unavailable", "Wrong address", "Refused", "Vehicle issue"];

export default function OrderScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = param(params.id);
  const router = useRouter();
  const { rider } = useRider();
  const [order, setOrder] = useState<RiderOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failing, setFailing] = useState(false);
  const [reason, setReason] = useState(FAIL_REASONS[0] ?? "");
  const tracking = useDeliveryTracking(order?.status === "OUT_FOR_DELIVERY", order?.id ?? null);

  useEffect(() => {
    let active = true;
    void api
      .getRiderOrder(id)
      .then((next) => {
        if (active) setOrder(next);
      })
      .catch((cause: unknown) => {
        if (active) setError(errorText(cause));
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function advance(status: RiderStatus, note?: string) {
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      setOrder(await api.updateRiderStatus(order.id, status, note));
      setFailing(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!order && !error) return <Loading />;
  if (!order) {
    return (
      <Screen>
        <Muted>{error}</Muted>
      </Screen>
    );
  }

  const step = NEXT[order.status];
  const fits = rider ? vehicleCanCarry(rider.vehicle, order.vehicleClass) : true;

  return (
    <Screen>
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>{order.number}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <Badge label={order.status.replaceAll("_", " ")} />
        <Badge label={`${weightClassLabel(order.weightClass)} · ${formatWeight(order.totalWeightKg)}`} tone="coral" />
        <Badge label={vehicleLabel(order.vehicleClass)} tone={fits ? "teal" : "coral"} />
      </View>
      {!fits ? <Muted>This load needs a {vehicleLabel(order.vehicleClass)}. Your shift vehicle is a {rider ? vehicleLabel(rider.vehicle) : "smaller vehicle"}.</Muted> : null}
      <Card>
        <Text style={{ color: colors.ink, fontWeight: "800" }}>{order.customerName}</Text>
        <Muted>{order.phone}</Muted>
        <Muted>
          {order.addressLine}, {order.pincode}
        </Muted>
        <Muted>{order.notes}</Muted>
      </Card>
      <Card>
        {order.items.map((item) => (
          <Text key={item.title} style={{ color: colors.ink }}>
            {formatQty(item.qty, item.unit)} · {item.title} · {formatWeight(item.qty * item.weightKg)}
          </Text>
        ))}
      </Card>
      {order.status === "OUT_FOR_DELIVERY" ? (
        <Card>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Live location</Text>
          <Muted>
            {tracking.state === "watching"
              ? "Sharing your position with the customer."
              : tracking.state === "denied"
                ? "Location permission is off."
                : "Waiting to start location updates."}
          </Muted>
          {tracking.last ? (
            <Muted>
              Last ping {tracking.last.lat.toFixed(5)}, {tracking.last.lon.toFixed(5)}
            </Muted>
          ) : null}
          {tracking.message ? <Muted>{tracking.message}</Muted> : null}
        </Card>
      ) : null}
      {step ? <Button label={busy ? "Saving…" : step.label} disabled={busy} onPress={() => void advance(step.status)} /> : null}
      {order.status === "OUT_FOR_DELIVERY" ? (
        <>
          <Button label="Proof of delivery" tone="teal" onPress={() => router.push({ pathname: "/pod/[id]", params: { id: order.id } })} />
          {failing ? (
            <>
              <Field label="Why did it fail?" value={reason} onChangeText={setReason} />
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {FAIL_REASONS.map((item) => (
                  <Button key={item} label={item} tone="ghost" onPress={() => setReason(item)} />
                ))}
              </View>
              <Button label="Confirm failed delivery" disabled={busy || !reason.trim()} onPress={() => void advance("FAILED", reason)} />
            </>
          ) : (
            <Button label="Delivery failed" tone="ghost" onPress={() => setFailing(true)} />
          )}
        </>
      ) : null}
      {order.status === "DELIVERED" ? <Muted>Delivered. This order is closed.</Muted> : null}
      {order.status === "FAILED" ? <Muted>Marked failed. {order.notes}</Muted> : null}
      {error ? <Muted>{error}</Muted> : null}
    </Screen>
  );
}
