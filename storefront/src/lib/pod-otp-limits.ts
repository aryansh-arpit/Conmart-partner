/** Shared delivery-OTP lockout limits. Chat and POD verification both read these. */
export const POD_OTP_MAX_ATTEMPTS = 5;
export const POD_OTP_LOCK_MS = 15 * 60 * 1000;

export function podOtpLockMinutes(): number {
  return Math.max(1, Math.round(POD_OTP_LOCK_MS / 60_000));
}
