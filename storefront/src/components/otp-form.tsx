"use client";

import { useActionState } from "react";
import { requestOtp, verifyOtp } from "@/lib/actions/store";

export function OtpForm({ dev }: { dev: boolean }) {
  const [sent, send, sending] = useActionState(async (_prev: { error?: string; sent?: boolean }, formData: FormData) => requestOtp(formData), {});
  const [verified, verify, verifying] = useActionState(async (_prev: { error?: string }, formData: FormData) => verifyOtp(formData), {});
  return (
    <div className="space-y-4">
      <form action={send} className="space-y-3 rounded-2xl border border-line bg-white p-4">
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="channel" value="sms" defaultChecked /> SMS</label>
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="channel" value="email" /> Email</label>
        <input name="phone" inputMode="tel" autoComplete="tel" placeholder="10-digit mobile" className="h-11 w-full rounded-xl border border-line px-3 text-base" />
        <input name="email" type="email" autoComplete="email" placeholder="Email, if you chose email" className="h-11 w-full rounded-xl border border-line px-3 text-base" />
        <button disabled={sending} className="h-11 rounded-xl bg-navy px-4 text-sm font-semibold text-white">Send code</button>
        {sent.error ? <p className="text-sm text-bad">{sent.error}</p> : null}
        {sent.sent ? <p className="text-sm text-ok">{dev ? "Code sent. In dev mode the owner can read it in Admin → OTP log." : "Code sent."}</p> : null}
      </form>
      <form action={verify} className="space-y-3 rounded-2xl border border-line bg-white p-4">
        <p className="text-xs text-steel">Use the same phone or email, and the same channel, as the code you just requested.</p>
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="channel" value="sms" defaultChecked /> SMS</label>
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="channel" value="email" /> Email</label>
        <input name="phone" inputMode="tel" placeholder="Mobile" className="h-11 w-full rounded-xl border border-line px-3 text-base" />
        <input name="email" type="email" placeholder="Email" className="h-11 w-full rounded-xl border border-line px-3 text-base" />
        <input name="code" inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" className="h-11 w-full rounded-xl border border-line px-3 text-base" />
        <button disabled={verifying} className="h-11 rounded-xl bg-amber px-4 text-sm font-semibold text-navy">Verify and continue</button>
        {verified.error ? <p className="text-sm text-bad">{verified.error}</p> : null}
      </form>
    </div>
  );
}
