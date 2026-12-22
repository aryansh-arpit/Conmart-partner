"use client";

import { useState } from "react";
import { useLang } from "@/components/language";

export function RiderLocate({ dev, lat, lon }: { dev: boolean; lat: number; lon: number }) {
  const { t } = useLang();
  const [msg, setMsg] = useState("");
  async function send(nextLat: number, nextLon: number, source: "gps" | "simulated") {
    setMsg("Sending location…");
    try {
      const response = await fetch("/api/v1/rider/location", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lat: nextLat, lon: nextLon, source }),
      });
      const body = (await response.json()) as { ok?: boolean; error?: { message?: string } };
      setMsg(body.ok ? "Location updated." : body.error?.message || "Could not update location.");
    } catch {
      setMsg("Could not reach the location service.");
    }
  }
  return (
    <div className="space-y-2">
      <button
        type="button"
        className="h-12 w-full rounded-xl bg-navy text-base font-semibold text-white"
        onClick={() => {
          if (!navigator.geolocation) {
            setMsg("This browser has no geolocation.");
            return;
          }
          navigator.geolocation.getCurrentPosition(
            (pos) => void send(pos.coords.latitude, pos.coords.longitude, "gps"),
            () => setMsg("Location permission was blocked."),
            { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 },
          );
        }}
      >
        {t("rider_share")}
      </button>
      {dev ? (
        <button type="button" className="h-12 w-full rounded-xl border border-line bg-white text-base font-semibold" onClick={() => void send(lat, lon, "simulated")}>
          {t("rider_sim")}
        </button>
      ) : null}
      {msg ? <p className="text-sm text-steel">{msg}</p> : null}
    </div>
  );
}

export function RiderDevOtp() {
  const [phone, setPhone] = useState("");
  const [msg, setMsg] = useState("");
  return (
    <div className="space-y-2 rounded-2xl border border-dashed border-line p-3">
      <p className="text-sm font-semibold">Dev OTP fallback</p>
      <input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" placeholder="Rider mobile" className="h-12 w-full rounded-xl border border-line px-3 text-base" />
      <button
        type="button"
        className="h-12 w-full rounded-xl border border-line text-base font-semibold"
        onClick={() => {
          void fetch("/api/v1/rider/auth", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ phone, intent: "otp" }),
          })
            .then((response) => response.json())
            .then((body: { ok?: boolean; data?: { devCode?: string }; error?: { message?: string } }) => {
              setMsg(body.data?.devCode ? `Dev code ${body.data.devCode}. No SMS was sent.` : body.error?.message || "Could not create a code.");
            })
            .catch(() => setMsg("Could not reach login."));
        }}
      >
        Create a dev code
      </button>
      {msg ? <p className="text-sm">{msg}</p> : null}
    </div>
  );
}
