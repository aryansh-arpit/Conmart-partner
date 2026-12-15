import { NextResponse } from "next/server";
import { bootstrap } from "./bootstrap";
import { getSqlite } from "./db";

export function buildId(): string {
  const raw = (process.env.RENDER_GIT_COMMIT || process.env.BUILD_ID || process.env.SOURCE_VERSION || "local").trim();
  return raw.slice(0, 80) || "local";
}

export function appVersion(): string {
  return (process.env.npm_package_version || "0.1.0").trim() || "0.1.0";
}

export function healthPayload(): Response {
  let db: "ok" | "error" = "error";
  try {
    bootstrap();
    const row = getSqlite().prepare("SELECT 1 as ok").get() as { ok: number } | undefined;
    if (row?.ok === 1) db = "ok";
  } catch {
    db = "error";
  }
  const body = {
    ok: db === "ok",
    data: {
      status: db === "ok" ? "ok" : "degraded",
      time: new Date().toISOString(),
      version: appVersion(),
      buildId: buildId(),
      db,
    },
  };
  return NextResponse.json(body, { status: db === "ok" ? 200 : 503 });
}
