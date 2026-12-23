import { createSign } from "node:crypto";
import fs from "node:fs";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const SEND_TIMEOUT_MS = 4000;
const TOKEN_TIMEOUT_MS = 4000;
const MAX_ATTEMPTS = 3;

export type FcmDataMessage = {
  token: string;
  data: Record<string, string>;
  ttlSec: number;
};

export type FcmSendResult = {
  ok: boolean;
  status: number;
  errorCode: string;
  unregistered: boolean;
};

type ServiceAccount = {
  projectId: string;
  clientEmail: string;
  privateKey: string;
};

type CachedAccess = {
  token: string;
  expiresAt: number;
  cacheKey: string;
};

let warned = false;
let cachedAccount: { path: string; mtimeMs: number; account: ServiceAccount } | null = null;
let cachedAccess: CachedAccess | null = null;
let fetchImpl: typeof fetch = fetch;

function hooterFlagOn(): boolean {
  const value = (process.env.HOOTER_PUSH_ENABLED || "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

function serviceAccountPath(): string {
  return (process.env.FIREBASE_SERVICE_ACCOUNT_FILE || "").trim();
}

function warnOnce(message: string): void {
  if (warned) return;
  warned = true;
  console.warn(`[fcm] ${message}`);
}

function b64url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input) : input;
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function readServiceAccount(): ServiceAccount | null {
  const file = serviceAccountPath();
  if (!file) {
    warnOnce("FIREBASE_SERVICE_ACCOUNT_FILE is missing; FCM sending is disabled.");
    return null;
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    warnOnce("FIREBASE_SERVICE_ACCOUNT_FILE is unreadable; FCM sending is disabled.");
    return null;
  }
  if (!stat.isFile()) {
    warnOnce("FIREBASE_SERVICE_ACCOUNT_FILE is unreadable; FCM sending is disabled.");
    return null;
  }
  if (cachedAccount && cachedAccount.path === file && cachedAccount.mtimeMs === stat.mtimeMs) return cachedAccount.account;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    warnOnce("FIREBASE_SERVICE_ACCOUNT_FILE is malformed; FCM sending is disabled.");
    cachedAccount = null;
    return null;
  }
  if (!parsed || typeof parsed !== "object") {
    warnOnce("FIREBASE_SERVICE_ACCOUNT_FILE is malformed; FCM sending is disabled.");
    return null;
  }
  const row = parsed as Record<string, unknown>;
  const projectId = typeof row.project_id === "string" ? row.project_id.trim() : "";
  const clientEmail = typeof row.client_email === "string" ? row.client_email.trim() : "";
  const privateKey = typeof row.private_key === "string" ? row.private_key : "";
  if (!projectId || !clientEmail || !privateKey.includes("BEGIN") || !/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(projectId)) {
    warnOnce("FIREBASE_SERVICE_ACCOUNT_FILE is malformed; FCM sending is disabled.");
    return null;
  }
  const account = { projectId, clientEmail, privateKey };
  cachedAccount = { path: file, mtimeMs: stat.mtimeMs, account };
  return account;
}

/** True only when HOOTER_PUSH_ENABLED is on and the service-account file is readable and well formed. PUSH_ENABLED is ignored. */
export function fcmSendReady(): boolean {
  if (!hooterFlagOn()) return false;
  return readServiceAccount() != null;
}

export function fcmProjectId(): string | null {
  return readServiceAccount()?.projectId ?? null;
}

function signJwt(account: ServiceAccount, nowSec: number): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(
    JSON.stringify({
      iss: account.clientEmail,
      scope: FCM_SCOPE,
      aud: TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const unsigned = `${header}.${claim}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${b64url(signer.sign(account.privateKey))}`;
}

async function mintAccessToken(account: ServiceAccount): Promise<string | null> {
  const cacheKey = `${account.clientEmail}:${account.projectId}`;
  if (cachedAccess && cachedAccess.cacheKey === cacheKey && cachedAccess.expiresAt > Date.now() + 60_000) {
    return cachedAccess.token;
  }
  const assertion = signJwt(account, Math.floor(Date.now() / 1000));
  let response: Response;
  try {
    response = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
  } catch {
    console.error("[fcm] access token request failed");
    return null;
  }
  if (!response.ok) {
    console.error(`[fcm] access token HTTP ${response.status}`);
    return null;
  }
  let body: { access_token?: unknown; expires_in?: unknown };
  try {
    body = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
  } catch {
    console.error("[fcm] access token returned invalid JSON");
    return null;
  }
  if (typeof body.access_token !== "string" || !body.access_token) {
    console.error("[fcm] access token missing");
    return null;
  }
  const expiresIn = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 3600;
  cachedAccess = { token: body.access_token, expiresAt: Date.now() + expiresIn * 1000, cacheKey };
  return cachedAccess.token;
}

function fcmErrorCode(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const error = (payload as { error?: { status?: unknown; details?: unknown } }).error;
  if (!error || typeof error !== "object") return "";
  if (Array.isArray(error.details)) {
    for (const detail of error.details) {
      if (detail && typeof detail === "object" && (detail as { errorCode?: unknown }).errorCode === "UNREGISTERED") return "UNREGISTERED";
    }
    for (const detail of error.details) {
      if (detail && typeof detail === "object" && typeof (detail as { errorCode?: unknown }).errorCode === "string") {
        return String((detail as { errorCode: string }).errorCode);
      }
    }
  }
  return typeof error.status === "string" ? error.status : "";
}

function retryable(status: number): boolean {
  return status === 429 || status >= 500;
}

async function postMessage(account: ServiceAccount, access: string, message: FcmDataMessage): Promise<FcmSendResult> {
  const url = `https://fcm.googleapis.com/v1/projects/${account.projectId}/messages:send`;
  const ttl = Math.max(1, Math.floor(message.ttlSec));
  const body = {
    message: {
      token: message.token,
      data: message.data,
      android: { priority: "HIGH", ttl: `${ttl}s` },
    },
  };
  let last: FcmSendResult = { ok: false, status: 0, errorCode: "", unregistered: false };
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: { authorization: `Bearer ${access}`, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch {
      last = { ok: false, status: 0, errorCode: "network", unregistered: false };
      if (attempt < MAX_ATTEMPTS) continue;
      console.error("[fcm] send failed");
      return last;
    }
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const errorCode = fcmErrorCode(payload);
    last = {
      ok: response.ok,
      status: response.status,
      errorCode,
      unregistered: errorCode === "UNREGISTERED",
    };
    if (response.ok) return last;
    if (retryable(response.status) && attempt < MAX_ATTEMPTS) continue;
    if (!last.unregistered) console.error(`[fcm] send HTTP ${response.status}${errorCode ? ` ${errorCode}` : ""}`);
    return last;
  }
  return last;
}

export async function sendFcmData(message: FcmDataMessage): Promise<FcmSendResult> {
  if (!fcmSendReady()) return { ok: false, status: 0, errorCode: "disabled", unregistered: false };
  const account = readServiceAccount();
  if (!account) return { ok: false, status: 0, errorCode: "disabled", unregistered: false };
  const access = await mintAccessToken(account);
  if (!access) return { ok: false, status: 0, errorCode: "auth", unregistered: false };
  return postMessage(account, access, message);
}

export function maskFcmToken(token: string): string {
  if (token.length <= 8) return "fcm[…]";
  return `fcm[${token.slice(0, 4)}...${token.slice(-4)}]`;
}

/** Tests replace fetch and clear caches. Production code does not call this. */
export function resetFcmClientForTests(nextFetch?: typeof fetch): void {
  warned = false;
  cachedAccount = null;
  cachedAccess = null;
  fetchImpl = nextFetch || fetch;
}
