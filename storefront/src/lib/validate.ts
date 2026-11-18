import { z } from "zod";

export const pinSchema = z.string().regex(/^[1-9]\d{5}$/);
export const phoneSchema = z.string().trim().min(10).max(15);
export const emailSchema = z.string().trim().email().max(120);
export const moneySchema = z.string().trim().regex(/^\d{1,7}(\.\d{1,2})?$/);

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(8).max(200),
  code: z.string().regex(/^\d{6}$/).optional(),
});

export const checkoutSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  email: z.string().trim().max(120).optional().or(z.literal("")),
  address: z.string().trim().min(8).max(300),
  area: z.string().trim().max(80).optional().or(z.literal("")),
  landmark: z.string().trim().max(80).optional().or(z.literal("")),
  gstin: z.string().trim().max(15).optional().or(z.literal("")),
  note: z.string().trim().max(300).optional().or(z.literal("")),
  coupon: z.string().trim().max(32).optional().or(z.literal("")),
  pincode: pinSchema,
  payment: z.enum(["cod", "razorpay", "khata"]),
});

export const otpRequestSchema = z.object({
  channel: z.enum(["sms", "email"]),
  phone: z.string().trim().max(15).optional().or(z.literal("")),
  email: z.string().trim().max(120).optional().or(z.literal("")),
});

export const statusSchema = z.object({
  id: z.coerce.number().int().positive(),
  status: z.enum(["placed", "confirmed", "out_for_delivery", "delivered", "cancelled"]),
  note: z.string().trim().max(300).optional().or(z.literal("")),
});

export function fieldString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}
