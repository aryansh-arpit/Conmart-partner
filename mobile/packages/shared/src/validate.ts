export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const local =
    digits.length === 12 && digits.startsWith("91")
      ? digits.slice(2)
      : digits.length === 11 && digits.startsWith("0")
        ? digits.slice(1)
        : digits;
  if (!/^[6-9]\d{9}$/.test(local)) return null;
  return local;
}

export function isOtp(raw: string): boolean {
  return /^\d{6}$/.test(raw.trim());
}

export function isPin(raw: string): boolean {
  return /^\d{4}$/.test(raw.trim());
}
