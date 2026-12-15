export async function createRazorpayOrder(receipt: string, amount: number): Promise<{ orderId: string } | null> {
  const key = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!key || !secret || amount < 100) return null;
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ amount, currency: "INR", receipt: receipt.slice(0, 40) }),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { id?: string };
  return body.id ? { orderId: body.id } : null;
}

export type RazorpayCheckout = {
  key: string;
  orderId: string;
  amount: number;
  currency: "INR";
};

export function razorpayCheckout(orderId: string, amount: number): RazorpayCheckout | null {
  const key = process.env.RAZORPAY_KEY_ID;
  if (!key) return null;
  return { key, orderId, amount, currency: "INR" };
}
