"use client";

import { useState } from "react";
import { checkPincode, resolveCurrentLocation } from "@/lib/actions/store";
import { deliveryAcrossCopy, type CityProfile, type CopyLang } from "@/lib/city-ui";

const AREAS = [
  { name: "Gomti Nagar", pin: "226010" },
  { name: "Hazratganj", pin: "226001" },
  { name: "Aliganj", pin: "226024" },
  { name: "Indira Nagar", pin: "226016" },
  { name: "Alambagh", pin: "226005" },
];

export function LocationSheet({
  city,
  lang,
  open,
  onClose,
}: {
  city: CityProfile;
  lang: CopyLang;
  open: boolean;
  onClose: () => void;
}) {
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!open) return null;
  const copy = deliveryAcrossCopy(city, lang);

  async function useGps() {
    setBusy(true);
    setError("");
    if (!navigator.geolocation) {
      setDenied(true);
      setBusy(false);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const result = await resolveCurrentLocation(position.coords.latitude, position.coords.longitude);
        setBusy(false);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        onClose();
      },
      () => {
        setDenied(true);
        setBusy(false);
      },
      { enableHighAccuracy: false, timeout: 8000 },
    );
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-black/40 p-3 sm:place-items-center" data-location-sheet="1">
      <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-xl">
        <p className="text-lg font-extrabold text-navy">{copy}</p>
        <p className="mt-1 text-sm text-steel">Use current location, pick an area, or enter a pincode.</p>
        <button type="button" onClick={() => void useGps()} disabled={busy} className="mt-3 h-11 w-full rounded-xl bg-navy text-sm font-semibold text-white">
          {busy ? "Checking location…" : "Use current location"}
        </button>
        {denied ? <p className="mt-2 text-sm text-coral-dk" data-gps-denied="1">Location access was denied. Pick an area or enter a pincode.</p> : null}
        {error ? <p className="mt-2 text-sm text-coral-dk">{error}</p> : null}
        <div className="mt-3 flex flex-wrap gap-2">
          {AREAS.map((area) => (
            <button
              key={area.pin}
              type="button"
              className="rounded-full border border-line px-3 py-1.5 text-sm font-semibold text-navy"
              onClick={() => {
                const data = new FormData();
                data.set("pincode", area.pin);
                void checkPincode(data).then(onClose);
              }}
            >
              {area.name}
            </button>
          ))}
        </div>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void checkPincode(data).then(onClose);
          }}
        >
          <input name="pincode" inputMode="numeric" maxLength={6} placeholder="Enter 6-digit pincode" className="h-11 flex-1 rounded-xl border border-line px-3" />
          <button className="h-11 rounded-xl bg-coral px-4 text-sm font-extrabold text-white">Save</button>
        </form>
        <button type="button" onClick={onClose} className="mt-3 w-full text-sm font-semibold text-steel">Skip for now</button>
      </div>
    </div>
  );
}
