import { otpDevMode, requireStaff } from "@/lib/auth";
import { getSqlite } from "@/lib/db";
import { formatWhen } from "@/lib/money";

export default async function OtpPage() {
  await requireStaff("otp.read");
  const dev = otpDevMode();
  const rows = getSqlite().prepare("SELECT destination, channel, dev_code as code, created_at as createdAt, consumed_at as consumedAt FROM otp_challenges ORDER BY id DESC LIMIT 40").all() as { destination: string; channel: string; code: string | null; createdAt: string; consumedAt: string | null }[];
  return (
    <div>
      <h1 className="display text-4xl">OTP log</h1>
      <p className="my-2 text-sm">{dev ? "Dev mode is on. Codes are visible here and in the server log. Turn OTP_DEV_MODE off in production." : "Dev mode is off. Codes are not stored in plain text."}</p>
      <ul className="space-y-1 text-sm">
        {rows.map((row) => <li key={row.createdAt + row.destination}>{formatWhen(row.createdAt)} · {row.channel} · {row.destination} · {dev ? row.code || "hidden" : "hidden"} · {row.consumedAt ? "used" : "open"}</li>)}
      </ul>
    </div>
  );
}
