"use server";

import { redirect } from "next/navigation";
import { cartId, currentCustomer, ensureCartId, readPin } from "../auth";
import { addQuoteToCart, applyReferralCode } from "../kaarigar";
import { lookupPin, lucknowId } from "../read";

async function cityIdNow(): Promise<number> {
  const pinRaw = await readPin();
  const pin = pinRaw ? lookupPin(pinRaw) : null;
  return pin?.status === "ok" ? pin.cityId : lucknowId();
}

export async function buyQuoteNow(token: string) {
  const id = await ensureCartId();
  const customer = await currentCustomer();
  const added = addQuoteToCart({ token, cartId: id, cityId: await cityIdNow(), customerId: customer?.id ?? null });
  if (!added.ok) redirect(`/q/${token}?error=${encodeURIComponent(added.error)}`);
  redirect("/checkout");
}

export async function openReferral(code: string) {
  const id = (await cartId()) || (await ensureCartId());
  applyReferralCode({ code, cartId: id, cityId: await cityIdNow() });
  redirect("/");
}
