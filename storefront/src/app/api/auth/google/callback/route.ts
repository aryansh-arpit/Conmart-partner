import { loginCustomer } from "@/lib/auth";
import { getDb, nowIso } from "@/lib/db";
import { customers } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const base = (process.env.APP_BASE_URL || url.origin).replace(/\/$/, "");
  const redirectUri = `${base}/api/auth/google/callback`;
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const jar = await cookies();
  const expected = jar.get("cm_google_state")?.value || "";
  jar.delete("cm_google_state");
  if (!code || !state || state !== expected || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.redirect(new URL("/account/login?error=google", url.origin));
  }
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenResponse.ok) return NextResponse.redirect(new URL("/account/login?error=google", url.origin));
  const token = (await tokenResponse.json()) as { access_token?: string };
  if (!token.access_token) return NextResponse.redirect(new URL("/account/login?error=google", url.origin));
  const profileResponse = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { authorization: `Bearer ${token.access_token}` },
  });
  if (!profileResponse.ok) return NextResponse.redirect(new URL("/account/login?error=google", url.origin));
  const profile = (await profileResponse.json()) as { sub?: string; email?: string; name?: string };
  if (!profile.sub || !profile.email) return NextResponse.redirect(new URL("/account/login?error=google", url.origin));
  const email = profile.email.trim().toLowerCase();
  const db = getDb();
  let customer = db.select().from(customers).where(eq(customers.googleSub, profile.sub)).get();
  if (!customer) {
    customer = db.select().from(customers).all().find((row) => row.email.toLowerCase() === email);
    if (customer) {
      db.update(customers).set({ googleSub: profile.sub, name: customer.name || profile.name || "" }).where(eq(customers.id, customer.id)).run();
    } else {
      const inserted = db
        .insert(customers)
        .values({ phone: null, email, name: profile.name || "", googleSub: profile.sub, createdAt: nowIso() })
        .run();
      customer = db.select().from(customers).where(eq(customers.id, Number(inserted.lastInsertRowid))).get();
    }
  }
  if (!customer) return NextResponse.redirect(new URL("/account/login?error=google", url.origin));
  if (customer.blocked) return NextResponse.redirect(new URL("/account/login?error=blocked", url.origin));
  await loginCustomer(customer.id);
  return NextResponse.redirect(new URL("/account/orders", url.origin));
}
