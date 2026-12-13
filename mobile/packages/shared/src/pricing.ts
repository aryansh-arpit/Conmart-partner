export type QuoteLine = {
  unitPaise: number;
  qty: number;
  gstRateBps: number;
  weightGrams: number;
};

export type CouponSpec = {
  code: string;
  type: "percent" | "flat";
  /** Percent coupons use basis points (1000 = 10%). Flat coupons are paise. */
  value: number;
  minOrderPaise: number;
  maxDiscountPaise: number | null;
};

export type CityCharge = {
  minOrderPaise: number;
  deliveryBasePaise: number;
  freeDeliveryAbovePaise: number | null;
  perKmPaise: number;
  includedKm: number;
  perKgPaise: number;
  surgePercent: number;
};

export const STANDARD_CITY_CHARGE: CityCharge = {
  minOrderPaise: 49900,
  deliveryBasePaise: 4900,
  freeDeliveryAbovePaise: 149900,
  perKmPaise: 1000,
  includedKm: 5,
  perKgPaise: 0,
  surgePercent: 0,
};

export const DELIVERY_GST_BPS = 1800;

export const DEV_COUPON: CouponSpec = {
  code: "WELCOME10",
  type: "percent",
  value: 1000,
  minOrderPaise: 0,
  maxDiscountPaise: 20000,
};

export function gstFromInclusive(amountPaise: number, rateBps: number): number {
  if (amountPaise <= 0 || rateBps <= 0) return 0;
  const taxable = Math.round((amountPaise * 10000) / (10000 + rateBps));
  return amountPaise - taxable;
}

export function deliveryFee(input: {
  subtotalPaise: number;
  weightGrams: number;
  distanceKm: number;
  city: CityCharge;
}): number {
  const extraKm = Math.max(0, input.distanceKm - input.city.includedKm);
  const kg = input.weightGrams > 0 ? Math.ceil(input.weightGrams / 1000) : 0;
  let fee = input.city.deliveryBasePaise + extraKm * input.city.perKmPaise + kg * input.city.perKgPaise;
  fee = Math.round((fee * (100 + Math.max(0, input.city.surgePercent))) / 100);
  const freeAt = input.city.freeDeliveryAbovePaise;
  if (freeAt != null && freeAt > 0 && input.subtotalPaise >= freeAt && input.city.surgePercent === 0) return 0;
  return Math.max(0, fee);
}

export type PricedQuote = {
  subtotalPaise: number;
  discountPaise: number;
  deliveryPaise: number;
  taxPaise: number;
  totalPaise: number;
  totalWeightKg: number;
};

export function quoteTotals(input: {
  lines: QuoteLine[];
  coupon: CouponSpec | null;
  city: CityCharge;
  distanceKm: number;
  deliveryGstBps?: number;
}): { ok: true; quote: PricedQuote } | { ok: false; error: string } {
  if (!input.lines.length) return { ok: false, error: "Your cart is empty." };
  for (const line of input.lines) {
    if (line.qty <= 0) return { ok: false, error: "Quantity must be at least 1." };
    if (line.unitPaise < 0) return { ok: false, error: "A price is invalid." };
  }
  const subtotalPaise = input.lines.reduce((sum, line) => sum + line.unitPaise * line.qty, 0);
  if (subtotalPaise < input.city.minOrderPaise) {
    return { ok: false, error: "Order is below the minimum for this city." };
  }
  let discountPaise = 0;
  if (input.coupon) {
    if (subtotalPaise < input.coupon.minOrderPaise) {
      return { ok: false, error: "This coupon needs a higher order value." };
    }
    discountPaise =
      input.coupon.type === "percent" ? Math.round((subtotalPaise * input.coupon.value) / 10000) : input.coupon.value;
    if (input.coupon.maxDiscountPaise != null) discountPaise = Math.min(discountPaise, input.coupon.maxDiscountPaise);
    discountPaise = Math.max(0, Math.min(discountPaise, subtotalPaise));
  }
  const weightGrams = input.lines.reduce((sum, line) => sum + line.weightGrams * line.qty, 0);
  const deliveryPaise = deliveryFee({
    subtotalPaise,
    weightGrams,
    distanceKm: input.distanceKm,
    city: input.city,
  });
  const netGoods = subtotalPaise - discountPaise;
  let goodsTax = 0;
  if (subtotalPaise > 0 && netGoods > 0) {
    let allocated = 0;
    input.lines.forEach((line, index) => {
      const gross = line.unitPaise * line.qty;
      const share = index === input.lines.length - 1 ? netGoods - allocated : Math.round((gross * netGoods) / subtotalPaise);
      allocated += share;
      goodsTax += gstFromInclusive(share, line.gstRateBps);
    });
  }
  const taxPaise = goodsTax + gstFromInclusive(deliveryPaise, input.deliveryGstBps ?? DELIVERY_GST_BPS);
  return {
    ok: true,
    quote: {
      subtotalPaise,
      discountPaise,
      deliveryPaise,
      taxPaise,
      totalPaise: netGoods + deliveryPaise,
      totalWeightKg: weightGrams / 1000,
    },
  };
}
