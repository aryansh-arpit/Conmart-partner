import type { NextConfig } from "next";

const analyticsScriptHosts = [
  "https://connect.facebook.net",
  "https://www.googletagmanager.com",
  "https://www.google-analytics.com",
  "https://googleads.g.doubleclick.net",
].join(" ");
const analyticsConnectHosts = [
  "https://connect.facebook.net",
  "https://www.facebook.com",
  "https://www.googletagmanager.com",
  "https://www.google-analytics.com",
  "https://region1.google-analytics.com",
  "https://www.googleadservices.com",
  "https://googleads.g.doubleclick.net",
].join(" ");
const analyticsImageHosts = [
  "https://www.facebook.com",
  "https://www.google-analytics.com",
  "https://www.googleadservices.com",
  "https://googleads.g.doubleclick.net",
  "https://www.googletagmanager.com",
].join(" ");
const analyticsFrameHosts = ["https://www.googletagmanager.com", "https://googleads.g.doubleclick.net"].join(" ");

function securityHeaders() {
  const env = (process.env.ENV || "development").toLowerCase();
  const production = env === "production";
  const dev = env === "development";
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    dev
      ? `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://checkout.razorpay.com ${analyticsScriptHosts}`
      : `script-src 'self' 'unsafe-inline' https://checkout.razorpay.com ${analyticsScriptHosts}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://cdn-upload.hyperzod.app https://www.conmart.in https://conmart.in https://*.s3.ap-south-1.amazonaws.com https://*.s3.amazonaws.com ${analyticsImageHosts}`,
    "font-src 'self'",
    `connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com ${analyticsConnectHosts}`,
    `frame-src https://api.razorpay.com https://checkout.razorpay.com ${analyticsFrameHosts}`,
    production ? "upgrade-insecure-requests" : "",
  ].filter(Boolean).join("; ");
  const headers = [
    { key: "Content-Security-Policy", value: csp },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), screen-wake-lock=(self)" },
    { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  ];
  if (production) headers.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });
  return headers;
}

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["better-sqlite3", "@node-rs/argon2", "sharp", "nodemailer"],
  experimental: {
    serverActions: {
      bodySizeLimit: "12mb",
    },
    // Base64 JSON for an 8 MB Parcha photo is about 11 MB, above the 10 MB proxy default.
    proxyClientMaxBodySize: "16mb",
  },
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders() }];
  },
  async rewrites() {
    return [
      { source: "/uploads/:path*", destination: "/media-files/:path*" },
      { source: "/product/:slug", destination: "/p/:slug" },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "cdn-upload.hyperzod.app", pathname: "/**" },
      { protocol: "https", hostname: "www.conmart.in", pathname: "/uploads/**" },
      { protocol: "https", hostname: "conmart.in", pathname: "/uploads/**" },
    ],
    formats: ["image/webp"],
    qualities: [75, 95],
    minimumCacheTTL: 60 * 60 * 24,
  },
};

export default nextConfig;
