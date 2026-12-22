import { formatWhen } from "@/lib/money";
import { VEHICLE_LABELS, isVehicle } from "@/lib/fleet";
import { trackingPayload } from "@/lib/delivery";
import { currentCustomer, currentStaff } from "@/lib/auth";
import { bootstrap } from "@/lib/bootstrap";
import { t, type Lang } from "@/lib/i18n";
import { displayEventNote, displayStatus, displayVehicle } from "@/lib/i18n/status";
import { shopContext } from "@/lib/shop-context";

export const dynamic = "force-dynamic";

function statusLabel(lang: Lang, status: string) {
  return displayStatus(lang, status);
}

function vehicleLabel(lang: Lang, vehicleType: string) {
  const labeled = displayVehicle(lang, vehicleType);
  if (labeled !== vehicleType.replaceAll("_", " ")) return labeled;
  if (isVehicle(vehicleType)) return VEHICLE_LABELS[vehicleType];
  return labeled;
}

export default async function TrackPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string; token?: string }> }) {
  bootstrap();
  const { id } = await params;
  const query = await searchParams;
  const shop = await shopContext();
  const customer = await currentCustomer();
  const staff = await currentStaff();
  const result = trackingPayload(Number(id), {
    token: query.t || query.token || "",
    customerId: customer?.id,
    staff: Boolean(staff),
  });
  if (!result.ok) {
    return (
      <div className="mx-auto max-w-lg space-y-2 px-1">
        <h1 className="display text-4xl">{t(shop.lang, "track_title")}</h1>
        <p>{t(shop.lang, "track_missing")} {t(shop.lang, "track_missing_help")}</p>
      </div>
    );
  }
  const track = result.data;
  const vehicle = track.vehicleType ? vehicleLabel(shop.lang, track.vehicleType) : "";
  const map = track.location
    ? `https://www.openstreetmap.org/?mlat=${track.location.lat}&mlon=${track.location.lon}#map=16/${track.location.lat}/${track.location.lon}`
    : "";
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <p className="text-sm font-semibold text-navy">{track.cityName}</p>
      <h1 className="display text-4xl">{track.number}</h1>
      <p className="text-sm text-steel">{statusLabel(shop.lang, track.deliveryStatus || track.status)} · {t(shop.lang, "track_placed", { when: formatWhen(track.placedAt, shop.lang) })}</p>
      {track.riderName ? <p>{t(shop.lang, "track_rider")} {track.riderName}{vehicle ? ` · ${vehicle}` : ""}</p> : <p className="text-sm text-steel">{t(shop.lang, "track_no_rider")}</p>}
      {track.etaMinutes ? <p className="text-lg font-semibold text-navy">{t(shop.lang, "track_eta", { eta: `${track.etaMinutes} min` })}</p> : null}
      {track.deliveryOtp ? <p className="rounded-xl border border-line bg-white p-3 text-sm">{t(shop.lang, "track_otp")} <span className="font-semibold tracking-widest">{track.deliveryOtp}</span>. {t(shop.lang, "track_otp_share")}</p> : null}
      {track.location ? (
        <div className="rounded-2xl border border-line bg-white p-3">
          <p className="text-sm">{t(shop.lang, "track_location")} {track.location.lat.toFixed(5)}, {track.location.lon.toFixed(5)}</p>
          <p className="text-xs text-steel">{t(shop.lang, "track_updated", { when: formatWhen(track.location.updatedAt, shop.lang) })}</p>
          <a className="mt-2 inline-flex h-12 items-center font-semibold text-navy" href={map}>{t(shop.lang, "track_map")}</a>
        </div>
      ) : <p className="text-sm text-steel">{t(shop.lang, "track_wait_ping")}</p>}
      <ol className="space-y-2">
        {track.timeline.map((event) => (
          <li key={`${event.status}-${event.at}`} className="rounded-2xl border border-line bg-white p-3">
            <p className="font-semibold">{statusLabel(shop.lang, event.status)}</p>
            <p className="text-xs text-steel">{formatWhen(event.at, shop.lang)}{event.note ? ` · ${displayEventNote(shop.lang, event.note)}` : ""}</p>
          </li>
        ))}
      </ol>
      {track.failureReason ? <p className="text-sm text-bad">{t(shop.lang, "track_failed", { reason: track.failureReason })}</p> : null}
      {track.pod ? (
        <section className="space-y-2 rounded-2xl border border-line bg-white p-3">
          <h2 className="font-semibold">{t(shop.lang, "track_pod")}</h2>
          <p className="text-sm">{t(shop.lang, "track_received", { name: track.pod.recipient })} · {formatWhen(track.pod.verifiedAt, shop.lang)}</p>
          {track.pod.note ? <p className="text-sm">{track.pod.note}</p> : null}
          {track.pod.photoUrl ? <img src={track.pod.photoUrl} alt={t(shop.lang, "track_photo")} className="max-h-64 rounded-xl object-cover" /> : null}
        </section>
      ) : null}
    </div>
  );
}
