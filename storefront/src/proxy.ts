import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  if ((process.env.ENV || "development") === "production") {
    const proto = request.headers.get("x-forwarded-proto");
    if (proto === "http") {
      const url = request.nextUrl.clone();
      url.protocol = "https:";
      url.host = request.headers.get("x-forwarded-host") || request.nextUrl.host;
      return NextResponse.redirect(url, 308);
    }
  }
  const response = NextResponse.next();
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(self), microphone=(self), geolocation=(self), screen-wake-lock=(self)");
  response.headers.set("X-Permitted-Cross-Domain-Policies", "none");
  if ((process.env.ENV || "development") === "production") {
    response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  const path = request.nextUrl.pathname;
  if (!path.startsWith("/api") && !path.startsWith("/_next")) {
    response.headers.append("Vary", "Cookie");
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|brand/).*)"],
};
