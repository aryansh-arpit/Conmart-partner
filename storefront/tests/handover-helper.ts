export async function handoverForPickup(orderId: number, riderId: number) {
  const { handoverOrder } = await import("../src/lib/handover");
  const saved = handoverOrder({ orderId, riderId, actor: "test" });
  if (!saved.ok) throw new Error(saved.error);
}
