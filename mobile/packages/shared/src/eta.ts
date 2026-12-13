/** Same bands the storefront uses for pincode ETAs. */
export function etaMinutesFor(distanceKm: number, override?: number | null): number {
  if (override != null && Number.isFinite(override) && override > 0) return Math.round(override);
  const km = Number.isFinite(distanceKm) ? distanceKm : 0;
  if (km <= 3) return 45;
  if (km <= 8) return 60;
  if (km <= 14) return 90;
  if (km <= 20) return 120;
  return 180;
}

export function etaLabel(minutes: number): string {
  const value = Math.max(1, Math.round(minutes));
  if (value < 120) return `${value} minutes`;
  const hours = Math.floor(value / 60);
  const mins = value % 60;
  const hourLabel = hours === 1 ? "1 hour" : `${hours} hours`;
  if (!mins) return hourLabel;
  return `${hourLabel} ${mins} minutes`;
}
