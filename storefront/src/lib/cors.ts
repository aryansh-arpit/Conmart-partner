const ALLOWED_ORIGINS = new Set([
  "https://conmart-customer-app.onrender.com",
  "https://conmart-rider-app.onrender.com",
  "https://deis8f1g07zz0.cloudfront.net",
  "https://d1hb39ccivk32e.cloudfront.net",
  "https://d2w8sgex5qm66v.cloudfront.net",
]);

function apply(headers: Headers, origin: string) {
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Vary", "Origin");
  headers.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, If-None-Match, X-Conmart-Lang");
  headers.set("Access-Control-Expose-Headers", "ETag, Cache-Control");
  headers.set("Access-Control-Max-Age", "600");
}

export function preflight(request: Request): Response {
  const headers = new Headers();
  const origin = request.headers.get("origin") || "";
  if (ALLOWED_ORIGINS.has(origin)) apply(headers, origin);
  return new Response(null, { status: 204, headers });
}

export function corsify(request: Request, response: Response): Response {
  const origin = request.headers.get("origin") || "";
  if (!ALLOWED_ORIGINS.has(origin)) return response;
  const headers = new Headers(response.headers);
  apply(headers, origin);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
