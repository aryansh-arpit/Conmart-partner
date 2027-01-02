import { formatWeight, vehicleLabel, type RiderJob } from "@conmart/shared";
import { colors } from "@conmart/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import { api } from "@/src/api";
import { useRider } from "@/src/session";
import { useDeliveryTracking } from "@/src/useDeliveryTracking";
import { Badge, Button, Card, Field, Loading, Muted, Screen, errorText, param } from "@/src/ui";

const NEXT: Record<string, { status: string; label: string }> = {
  ASSIGNED: { status: "ACCEPTED", label: "Accept order" },
  ACCEPTED: { status: "PICKED_UP", label: "Mark picked up" },
  PICKED_UP: { status: "OUT_FOR_DELIVERY", label: "Start delivery" },
};

const FAIL_REASONS = ["Customer unavailable", "Wrong address", "Refused", "Vehicle issue"];

export default function OrderScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Number(param(params.id));
  const router = useRouter();
  const { rider } = useRider();
  const [order, setOrder] = useState<RiderJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failing, setFailing] = useState(false);
  const [reason, setReason] = useState(FAIL_REASONS[0] ?? "");

  const load = useCallback(() => {
    if (!Number.isFinite(id) || id <= 0) return;
    void api
      .riderOrder(id)
      .then((next) => setOrder(next))
      .catch((cause: unknown) => setError(errorText(cause)));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const tracking = useDeliveryTracking(order?.deliveryStatus === "OUT_FOR_DELIVERY");

  async function advance(status: string, note?: string) {
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateRiderStatus(order.id, status, note);
      const next = await api.riderOrder(order.id);
      setOrder(next);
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

  const step = NEXT[order.deliveryStatus];

  return (
    <Screen>
      <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "800" }}>{order.number}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <Badge label={order.deliveryStatus.replaceAll("_", " ")} />
        <Badge label={`${formatWeight(order.loadGrams / 1000)} · ${vehicleLabel(order.vehicleClass)}`} tone="coral" />
        <Badge label={order.fits ? "Fits your vehicle" : "Over capacity"} tone={order.fits ? "teal" : "coral"} />
      </View>
      {!order.fits && rider ? (
        <Muted>
          This load needs a {vehicleLabel(order.vehicleClass)}. Your shift vehicle is a {vehicleLabel(rider.vehicleType)} rated to {formatWeight(rider.maxLoadKg)}.
        </Muted>
      ) : null}
      <Card>
        <Text style={{ color: colors.ink, fontWeight: "800" }}>{order.customerName}</Text>
        <Muted>{order.phone}</Muted>
        <Muted>{order.dropAddress}</Muted>
        <Muted>
          Pickup {order.pickupName}
          {order.pickupAddress ? ` · ${order.pickupAddress}` : ""}
        </Muted>
        {order.failureReason ? <Muted>Failure: {order.failureReason}</Muted> : null}
        {order.practiceOtpHint ? <Muted>Practice delivery code {order.practiceOtpHint}. The live API does not show this to the rider.</Muted> : null}
      </Card>
      <Card>
        {order.items.map((item) => (
          <Text key={item.name} style={{ color: colors.ink }}>
            {item.qty} × {item.name}
          </Text>
        ))}
      </Card>
      {order.deliveryStatus === "OUT_FOR_DELIVERY" ? (
        <Card>
          <Text style={{ color: colors.ink, fontWeight: "800" }}>Live location</Text>
          <Muted>
            {tracking.state === "watching"
              ? "Sharing your position. The server refreshes ETA for every open job."
              : tracking.state === "denied"
                ? "Location permission is off."
                : "Waiting to start location updates."}
          </Muted>
          {tracking.last ? (
            <Muted>
              Last ping {tracking.last.lat.toFixed(5)}, {tracking.last.lon.toFixed(5)}
              {tracking.etaMinutes != null ? ` · ETA ${tracking.etaMinutes} min` : ""}
            </Muted>
          ) : null}
          {tracking.message ? <Muted>{tracking.message}</Muted> : null}
        </Card>
      ) : null}
      {step ? <Button label={busy ? "Saving…" : step.label} disabled={busy} onPress={() => void advance(step.status)} /> : null}
      {order.deliveryStatus === "OUT_FOR_DELIVERY" ? (
        <>
          <Button label="Proof of delivery" tone="teal" onPress={() => router.push({ pathname: "/pod/[id]", params: { id: String(order.id) } })} />
          {failing ? (
            <>
              <Field label="Why did it fail?" value={reason} onChangeText={setReason} />
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {FAIL_REASONS.map((item) => (
                  <Button key={item} label={item} tone="ghost" onPress={() => setReason(item)} />
                ))}
              </View>
              <Button label="Confirm failed delivery" disabled={busy || reason.trim().length < 3} onPress={() => void advance("FAILED", reason)} />
            </>
          ) : (
            <Button label="Delivery failed" tone="ghost" onPress={() => setFailing(true)} />
          )}
        </>
      ) : null}
      {order.deliveryStatus === "DELIVERED" ? <Muted>Delivered. This order is closed.</Muted> : null}
      {error ? <Muted>{error}</Muted> : null}
    </Screen>
  );
}
