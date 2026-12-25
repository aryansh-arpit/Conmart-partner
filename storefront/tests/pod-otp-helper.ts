export async function readPodOtp(orderId: number): Promise<string> {
  const { revealPodOtp } = await import("../src/lib/pod-security");
  return revealPodOtp(orderId);
}
