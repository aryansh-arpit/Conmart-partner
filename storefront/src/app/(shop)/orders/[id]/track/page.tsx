import { formatWhen } from "@/lib/money";
import { VEHICLE_LABELS, isVehicle } from "@/lib/fleet";
import { trackingPayload } from "@/lib/delivery";
import { currentCustomer, currentStaff, readCheckoutLang } from "@/lib/auth";
import { bootstrap } from "@/lib/bootstrap";
import { OrderThumb } from "@/components/order-thumb";
import { t } from "@/lib/i18n";
import { arrivingText, loadOrderCard, orderStillArriving } from "@/lib/order-display";

export const dynamic = "force-dynamic";

export default async function TrackPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string; token?: string }> }) {
  bootstrap();
  const { id } = await params;
  const query = await searchParams;
  const lang = await readCheckoutLang();
  const customer = await currentCustomer();
  const staff = await currentStaff();
  const result = trackingPayload(Number(id), {
    token: query.t || query.token || "",
    customerId: customer?.id,
    staff: Boolean(staff),
  });
  if (!result.ok) {
    return (
      <div className="mx-auto max-w-lg space-y-2 overflow-x-hidden px-1">
        <h1 className="text-3xl font-extrabold text-navy">Track delivery</h1>
        <p>We could not find that delivery. Open the tracking link from your order confirmation.</p>
      </div>
    );
  }
  const track = result.data;
  const card = loadOrderCard(track.id);
  const vehicle = isVehicle(track.vehicleType) ? VEHICLE_LABELS[track.vehicleType] : track.vehicleType.replaceAll("_", " ");
  const map = track.location
    ? `https://www.openstreetmap.org/?mlat=${track.location.lat}&mlon=${track.location.lon}#map=16/${track.location.lat}/${track.location.lon}`
    : "";
  const status = track.deliveryStatus ? track.deliveryStatus.replaceAll("_", " ") : track.status.replaceAll("_", " ");
  const when = track.etaMinutes
    ? `ETA about ${track.etaMinutes} min`
    : orderStillArriving(track.status, track.deliveryStatus) && card.timing
      ? arrivingText(lang, card.timing)
      : formatWhen(track.placedAt);
  return (
    <div className="mx-auto max-w-lg space-y-4 overflow-x-hidden">
      <div className="flex gap-3">
        <OrderThumb src={card.items[0]?.imageUrl || null} alt={card.itemsSummary || track.number} size={64} />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-2xl font-extrabold leading-tight text-navy">{card.itemsSummary || "Your order"}</h1>
          <p className="mt-1 text-sm text-steel">{status} · {when}</p>
          <p className="mt-1 text-xs text-steel">{t(lang, "order_id")}: {track.number}</p>
        </div>
      </div>
      <p className="text-sm font-semibold text-navy">{track.cityName}</p>
      {track.riderName ? <p>Rider {track.riderName}{vehicle ? ` · ${vehicle}` : ""}</p> : <p className="text-sm text-steel">A rider has not been assigned yet.</p>}
      {track.deliveryOtp ? <p className="rounded-xl border border-line bg-white p-3 text-sm">Delivery OTP <span className="font-extrabold tracking-widest">{track.deliveryOtp}</span>. Share this with the rider at your site.</p> : null}
      {track.location ? (
        <div className="rounded-2xl border border-line bg-white p-3">
          <p className="text-sm">Last location {track.location.lat.toFixed(5)}, {track.location.lon.toFixed(5)}</p>
          <p className="text-xs text-steel">Updated {formatWhen(track.location.updatedAt)}</p>
          <a className="mt-2 inline-flex h-12 items-center font-semibold text-navy" href={map}>Open map</a>
        </div>
      ) : <p className="text-sm text-steel">Waiting for the rider&apos;s first location ping.</p>}
      <ol className="space-y-2">
        {track.timeline.map((event) => (
          <li key={`${event.status}-${event.at}`} className="rounded-2xl border border-line bg-white p-3">
            <p className="font-semibold">{event.status.replaceAll("_", " ")}</p>
            <p className="text-xs text-steel">{formatWhen(event.at)}{event.note ? ` · ${event.note}` : ""}</p>
          </li>
        ))}
      </ol>
      {track.failureReason ? <p className="text-sm text-bad">Failed: {track.failureReason}</p> : null}
      {track.pod ? (
        <section className="space-y-2 rounded-2xl border border-line bg-white p-3">
          <h2 className="font-semibold">Proof of delivery</h2>
          <p className="text-sm">Received by {track.pod.recipient} · {formatWhen(track.pod.verifiedAt)}</p>
          {track.pod.note ? <p className="text-sm">{track.pod.note}</p> : null}
          {track.pod.photoUrl ? <img src={track.pod.photoUrl} alt="Delivery photo" className="max-h-64 rounded-xl object-cover" /> : null}
        </section>
      ) : null}
    </div>
  );
}
