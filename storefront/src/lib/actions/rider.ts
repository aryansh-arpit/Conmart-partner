"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { otpDevMode } from "../auth";
import { rejectRiderOffer, transitionDelivery } from "../delivery";
import { completePod } from "../delivery";
import { loginRider, logoutRider, riderFromToken } from "../rider-auth";
import { setRiderShift } from "../delivery";
import { assertSameOrigin, clientIp, rateLimit } from "../security";

const COOKIE = "cm_rider";

function cookieBase(maxAge: number) {
  return { httpOnly: true, sameSite: "lax" as const, secure: process.env.ENV === "production", path: "/", maxAge };
}

async function sessionRider() {
  const jar = await cookies();
  return riderFromToken(jar.get(COOKIE)?.value || "");
}

export async function riderPinLogin(formData: FormData) {
  await assertSameOrigin();
  if (!rateLimit(`rider-login:${await clientIp()}`, 12, 15 * 60 * 1000)) redirect("/rider?error=rate");
  const result = loginRider(String(formData.get("phone") || ""), String(formData.get("pin") || ""));
  if (!result.ok) redirect("/rider?error=1");
  const jar = await cookies();
  jar.set(COOKIE, result.token, cookieBase(60 * 60 * 24 * 14));
  redirect("/rider");
}

export async function riderPinLogout() {
  const jar = await cookies();
  logoutRider(jar.get(COOKIE)?.value || null);
  jar.delete(COOKIE);
  redirect("/rider");
}

export async function riderShift(formData: FormData) {
  await assertSameOrigin();
  const rider = await sessionRider();
  if (!rider) redirect("/rider");
  const saved = setRiderShift({
    riderId: rider.id,
    online: formData.get("online") === "1",
    vehicleType: String(formData.get("vehicleType") || rider.vehicleType),
    maxLoadKg: Number(formData.get("maxLoadKg") || rider.maxLoadKg),
    cityId: Number(formData.get("cityId") || 0) || null,
    warehouseId: Number(formData.get("warehouseId") || 0) || null,
  });
  if (!saved.ok) redirect(`/rider?error=${encodeURIComponent(saved.error)}`);
  redirect("/rider");
}

export async function riderReject(formData: FormData) {
  await assertSameOrigin();
  const rider = await sessionRider();
  if (!rider) redirect("/rider");
  const rejected = rejectRiderOffer(Number(formData.get("orderId") || 0), rider.id, "rejected");
  if (!rejected.ok) redirect(`/rider?error=${encodeURIComponent(rejected.error)}`);
  redirect("/rider");
}

export async function riderAdvance(formData: FormData) {
  await assertSameOrigin();
  const rider = await sessionRider();
  if (!rider) redirect("/rider");
  const status = String(formData.get("status") || "");
  if (status !== "ACCEPTED" && status !== "AT_WAREHOUSE" && status !== "PICKED_UP" && status !== "OUT_FOR_DELIVERY" && status !== "FAILED") {
    redirect("/rider?error=status");
  }
  const moved = transitionDelivery(Number(formData.get("orderId") || 0), rider.id, status, {
    reason: String(formData.get("reason") || ""),
    actor: `rider:${rider.id}`,
  });
  if (!moved.ok) redirect(`/rider?error=${encodeURIComponent(moved.error)}`);
  redirect("/rider");
}

export async function riderPod(formData: FormData) {
  await assertSameOrigin();
  const rider = await sessionRider();
  if (!rider) redirect("/rider");
  const file = formData.get("photo");
  if (!(file instanceof File)) redirect("/rider?error=Add%20a%20photo");
  const saved = await completePod({
    orderId: Number(formData.get("orderId") || 0),
    riderId: rider.id,
    otp: String(formData.get("otp") || ""),
    recipient: String(formData.get("recipient") || ""),
    note: String(formData.get("note") || ""),
    photo: { bytes: Buffer.from(await file.arrayBuffer()), contentType: file.type || "image/jpeg", filename: file.name || "pod.jpg" },
    actor: `rider:${rider.id}`,
    collectedAmount: formData.get("collectedAmount") == null || String(formData.get("collectedAmount") || "") === "" ? null : Number(formData.get("collectedAmount")),
  });
  if (!saved.ok) redirect(`/rider?error=${encodeURIComponent(saved.error)}`);
  redirect("/rider?ok=Delivered");
}

export async function devModeFlag() {
  return otpDevMode();
}
