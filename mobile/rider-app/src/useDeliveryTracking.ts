import * as Location from "expo-location";
import { useEffect, useState } from "react";
import { api } from "./api";

export function useDeliveryTracking(enabled: boolean) {
  const [state, setState] = useState<"idle" | "watching" | "denied" | "error">("idle");
  const [last, setLast] = useState<{ lat: number; lon: number } | null>(null);
  const [etaMinutes, setEtaMinutes] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setState("idle");
      setMessage(null);
      return;
    }
    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;
    void (async () => {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (cancelled) return;
      if (permission.status !== "granted") {
        setState("denied");
        setMessage("Location permission is off. Turn it on to share this delivery.");
        return;
      }
      subscription = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 15000, distanceInterval: 25 },
        (position) => {
          const lat = position.coords.latitude;
          const lon = position.coords.longitude;
          setLast({ lat, lon });
          void api
            .postRiderLocation({
              lat,
              lon,
              accuracy: position.coords.accuracy,
              source: "gps",
            })
            .then((result) => {
              setEtaMinutes(result.etaMinutes);
              setMessage(null);
            })
            .catch((error: unknown) => {
              setMessage(error instanceof Error ? error.message : "Location could not be sent.");
            });
        },
      );
      if (cancelled) {
        subscription.remove();
        subscription = null;
        return;
      }
      setState("watching");
    })().catch((error: unknown) => {
      if (cancelled) return;
      setState("error");
      setMessage(error instanceof Error ? error.message : "Location is unavailable.");
    });
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [enabled]);

  return { state, last, etaMinutes, message };
}
