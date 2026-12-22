import { riderAdvance, riderPod, riderReject } from "@/lib/actions/rider";
import type { RiderJob } from "@/lib/delivery";
import { formatKg } from "@/lib/fleet";
import { t, type Lang } from "@/lib/i18n";
import { displayStatus, displayVehicle } from "@/lib/i18n/status";

const inputClass = "h-12 w-full rounded-xl border border-line px-3 text-base";
const nextStatus: Record<string, string> = { ASSIGNED: "ACCEPTED", ACCEPTED: "AT_WAREHOUSE", AT_WAREHOUSE: "PICKED_UP", PICKED_UP: "OUT_FOR_DELIVERY" };
const nextKey: Record<string, "rider_accept" | "rider_at_wh" | "rider_picked" | "rider_ofd"> = {
  ASSIGNED: "rider_accept",
  ACCEPTED: "rider_at_wh",
  AT_WAREHOUSE: "rider_picked",
  PICKED_UP: "rider_ofd",
};

export function riderVisibleJobs(jobs: RiderJob[]): RiderJob[] {
  return jobs.filter((job) => ["ASSIGNED", "ACCEPTED", "AT_WAREHOUSE", "PICKED_UP", "OUT_FOR_DELIVERY"].includes(job.deliveryStatus));
}

export function RiderAssignedJobs({ jobs, lang = "hinglish" }: { jobs: RiderJob[]; lang?: Lang }) {
  const visible = riderVisibleJobs(jobs);
  return (
    <>
      <h2 className="text-lg font-semibold">{t(lang, "rider_jobs")}</h2>
      {!visible.length ? <p className="text-base text-steel">{t(lang, "rider_no_jobs")}</p> : null}
      {visible.map((job) => (
        <article key={job.id} className="cm-card space-y-2 p-3">
          <p className="font-semibold">{job.number}</p>
          {job.cancelled ? <p className="text-base font-medium text-coral">{t(lang, "hooter_cancelled")}</p> : null}
          <p className="text-base">{displayStatus(lang, job.deliveryStatus)} · {formatKg(job.loadGrams)} · {t(lang, "rider_needs", { vehicle: displayVehicle(lang, job.vehicleClass) })}</p>
          <p className={`text-base font-medium ${job.fits ? "text-navy" : "text-coral"}`}>{job.fits ? t(lang, "rider_fits") : t(lang, "rider_over")}</p>
          <p className="text-base">{t(lang, "rider_pickup", { name: job.pickupName, address: job.pickupAddress })}</p>
          <p className="text-base">{t(lang, "rider_drop", { name: job.customerName, address: job.dropAddress })}</p>
          <a className="text-base font-medium text-navy" href={`tel:${job.phone}`}>{job.phone}</a>
          <ul className="text-base">{job.items.map((item) => <li key={item.name}>{item.qty} × {item.name}</li>)}</ul>
          {job.cancelled ? null : job.deliveryStatus === "ASSIGNED" && job.offerExpiresAt ? (
            <p className="text-base font-medium">{t(lang, "rider_offer_expires", { when: job.offerExpiresAt })}</p>
          ) : null}
          {!job.cancelled && nextStatus[job.deliveryStatus] ? (
            <form action={riderAdvance}>
              <input type="hidden" name="orderId" value={job.id} />
              <input type="hidden" name="status" value={nextStatus[job.deliveryStatus]} />
              <button className="h-12 w-full rounded-xl bg-coral-dk text-base font-medium text-white">{t(lang, nextKey[job.deliveryStatus])}</button>
            </form>
          ) : null}
          {!job.cancelled && job.deliveryStatus === "ASSIGNED" ? (
            <form action={riderReject}>
              <input type="hidden" name="orderId" value={job.id} />
              <button className="h-12 w-full rounded-xl border border-line text-base font-medium">{t(lang, "rider_reject")}</button>
            </form>
          ) : null}
          {!job.cancelled && job.deliveryStatus === "OUT_FOR_DELIVERY" ? (
            <form action={riderPod} className="space-y-2">
              <input type="hidden" name="orderId" value={job.id} />
              <input name="photo" type="file" accept="image/*" capture="environment" required className="text-base" />
              <input name="otp" inputMode="numeric" placeholder={t(lang, "rider_otp")} required className={inputClass} />
              <input name="recipient" placeholder={t(lang, "rider_recipient")} required className={inputClass} />
              <input name="note" placeholder={t(lang, "rider_note")} className={inputClass} />
              <button className="h-12 w-full rounded-xl bg-navy text-base font-medium text-white">{t(lang, "rider_confirm")}</button>
            </form>
          ) : null}
          {!job.cancelled && job.deliveryStatus !== "DELIVERED" ? (
            <form action={riderAdvance} className="space-y-2">
              <input type="hidden" name="orderId" value={job.id} />
              <input type="hidden" name="status" value="FAILED" />
              <select name="reason" className={inputClass} defaultValue="Customer unavailable">
                <option value="Customer unavailable">{t(lang, "rider_fail_unavailable")}</option>
                <option value="Wrong address">{t(lang, "rider_fail_address")}</option>
                <option value="Vehicle breakdown">{t(lang, "rider_fail_vehicle")}</option>
                <option value="Refused delivery">{t(lang, "rider_fail_refused")}</option>
                <option value="Damaged goods">{t(lang, "rider_fail_damaged")}</option>
              </select>
              <button className="h-12 w-full rounded-xl border border-line text-base font-medium">{t(lang, "rider_fail")}</button>
            </form>
          ) : null}
        </article>
      ))}
    </>
  );
}
