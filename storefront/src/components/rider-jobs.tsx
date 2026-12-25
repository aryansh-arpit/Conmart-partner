import { riderAdvance, riderPod, riderReject } from "@/lib/actions/rider";
import type { RiderJob } from "@/lib/delivery";
import { formatKg } from "@/lib/fleet";
import { HOOTER_TEXT } from "@/lib/hooter-text";

const inputClass = "h-12 w-full rounded-xl border border-line px-3 text-base";
const nextStatus: Record<string, string> = { ASSIGNED: "ACCEPTED", ACCEPTED: "AT_WAREHOUSE", AT_WAREHOUSE: "PICKED_UP", PICKED_UP: "OUT_FOR_DELIVERY" };
const nextLabel: Record<string, string> = { ASSIGNED: "Accept", ACCEPTED: "At warehouse", AT_WAREHOUSE: "Picked up", PICKED_UP: "Out for delivery" };

export function riderVisibleJobs(jobs: RiderJob[]): RiderJob[] {
  return jobs.filter((job) => job.cancelled || ["ASSIGNED", "ACCEPTED", "AT_WAREHOUSE", "PICKED_UP", "OUT_FOR_DELIVERY"].includes(job.deliveryStatus));
}

export function RiderAssignedJobs({ jobs }: { jobs: RiderJob[] }) {
  const visible = riderVisibleJobs(jobs);
  return (
    <>
      <h2 className="text-lg font-extrabold">Assigned orders</h2>
      {!visible.length ? <p className="text-sm text-steel">No active drops.</p> : null}
      {visible.map((job) => (
        <article key={job.id} className="space-y-2 rounded-2xl border border-line bg-white p-3">
          <p className="font-semibold">{job.number}</p>
          {job.cancelled ? <p className="text-sm font-medium text-coral" data-testid="rider-return-alert">{HOOTER_TEXT.cancelled} Return goods to warehouse. Collect ₹0.</p> : null}
          <p className="text-sm">{job.deliveryStatus.replaceAll("_", " ")} · {formatKg(job.loadGrams)} · needs {job.vehicleClass.replaceAll("_", " ")}</p>
          <p className={`text-sm font-semibold ${job.fits ? "text-navy" : "text-coral"}`}>{job.fits ? "Fits your vehicle" : "Over your vehicle capacity"}</p>
          <p className="text-sm">Pickup {job.pickupName}: {job.pickupAddress}</p>
          <p className="text-sm">Drop {job.customerName}: {job.dropAddress}</p>
          <a className="text-sm font-semibold text-navy" href={`tel:${job.phone}`}>{job.phone}</a>
          <ul className="text-sm">{job.items.map((item) => <li key={item.name}>{item.qty} × {item.name}</li>)}</ul>
          {job.pickupItem ? <p className="text-sm font-semibold text-coral" data-testid="rider-pickup-item">Pickup {job.pickupItem.qty} × {job.pickupItem.name} from {job.pickupItem.orderNumber}. {job.pickupItem.note}</p> : null}
          {job.paymentMethod === "cod" ? <p className="text-sm font-semibold" data-testid="rider-collect-due">Collect ₹{(job.collectDuePaise / 100).toFixed(0)}</p> : null}
          {job.deliveryFeeNote ? <p className="text-sm font-medium text-ok" data-testid="rider-fee-waived">{job.deliveryFeeNote}</p> : null}
          {job.cancelled ? null : job.deliveryStatus === "ASSIGNED" && job.offerExpiresAt ? (
            <p className="text-sm font-semibold">Offer expires {job.offerExpiresAt}</p>
          ) : null}
          {!job.cancelled && nextStatus[job.deliveryStatus] ? (
            <form action={riderAdvance}>
              <input type="hidden" name="orderId" value={job.id} />
              <input type="hidden" name="status" value={nextStatus[job.deliveryStatus]} />
              <button className="h-12 w-full rounded-xl bg-coral text-base font-semibold text-white">{nextLabel[job.deliveryStatus]}</button>
            </form>
          ) : null}
          {!job.cancelled && job.deliveryStatus === "ASSIGNED" ? (
            <form action={riderReject}>
              <input type="hidden" name="orderId" value={job.id} />
              <button className="h-12 w-full rounded-xl border border-line text-base font-semibold">Reject</button>
            </form>
          ) : null}
          {!job.cancelled && job.deliveryStatus === "OUT_FOR_DELIVERY" ? (
            <form action={riderPod} className="space-y-2">
              <input type="hidden" name="orderId" value={job.id} />
              <input name="photo" type="file" accept="image/*" capture="environment" required className="text-sm" />
              <input name="otp" inputMode="numeric" placeholder="4-digit delivery OTP" required className={inputClass} />
              <input name="recipient" placeholder="Recipient name" required className={inputClass} />
              <input name="note" placeholder="Note (optional)" className={inputClass} />
              {job.paymentMethod === "cod" ? (
                <input name="collectedAmount" inputMode="decimal" placeholder={`Cash collected ₹ (due ${(job.collectDuePaise / 100).toFixed(0)})`} required className={inputClass} />
              ) : null}
              <button className="h-12 w-full rounded-xl bg-navy text-base font-semibold text-white">Confirm delivery</button>
            </form>
          ) : null}
          {!job.cancelled && job.deliveryStatus !== "DELIVERED" ? (
            <form action={riderAdvance} className="space-y-2">
              <input type="hidden" name="orderId" value={job.id} />
              <input type="hidden" name="status" value="FAILED" />
              <select name="reason" className={inputClass} defaultValue="Customer unavailable">
                <option>Customer unavailable</option>
                <option>Wrong address</option>
                <option>Vehicle breakdown</option>
                <option>Refused delivery</option>
                <option>Damaged goods</option>
              </select>
              <button className="h-12 w-full rounded-xl border border-line text-base font-semibold">Mark failed</button>
            </form>
          ) : null}
        </article>
      ))}
    </>
  );
}
