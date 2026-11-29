import { randomId } from "@/lib/passwords";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function redirectUri(request: Request): string | null {
  const id = process.env.GOOGLE_CLIENT_ID;
  if (!id || !process.env.GOOGLE_CLIENT_SECRET) return null;
  const base = (process.env.APP_BASE_URL || new URL(request.url).origin).replace(/\/$/, "");
  return `${base}/api/auth/google/callback`;
}

export async function GET(request: Request) {
  const uri = redirectUri(request);
  if (!uri || !process.env.GOOGLE_CLIENT_ID) {
    return NextResponse.redirect(new URL("/account/login", request.url));
  }
  const state = randomId(16);
  const jar = await cookies();
  jar.set("cm_google_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.ENV === "production" || process.env.ENV === "staging",
    path: "/",
    maxAge: 600,
  });
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", process.env.GOOGLE_CLIENT_ID);
  url.searchParams.set("redirect_uri", uri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  return NextResponse.redirect(url);
}
