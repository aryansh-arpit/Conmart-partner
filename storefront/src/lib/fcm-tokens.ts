import { getSqlite, nowIso } from "./db";
import { staffAlertScopeForAdmin } from "./order-alerts";

export type FcmApp = "admin" | "rider";

export type FcmRegisterInput = {
  token: string;
  previousToken?: string;
  transport: "fcm";
  platform: "android";
  app: FcmApp;
  deviceId: string;
  hooterCapable: true;
  channels: string[];
  appVersion: string;
  staffId: number | null;
  riderId: number | null;
  storeId: number;
  cityId: number;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FCM_TOKEN_RE = /^[A-Za-z0-9:_-]{32,4096}$/;

export function normalizeFcmToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const token = value.trim();
  if (!FCM_TOKEN_RE.test(token)) return null;
  if (/^ExponentPushToken\[/i.test(token)) return null;
  return token;
}

export function parseDeviceId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return UUID_RE.test(id) ? id.toLowerCase() : null;
}

export function parseFcmApp(value: unknown): FcmApp | null {
  if (typeof value !== "string") return null;
  const app = value.trim().toLowerCase();
  return app === "admin" || app === "rider" ? app : null;
}

function parseChannels(value: unknown, app: FcmApp): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 4) return null;
  const channels = value.map((item) => (typeof item === "string" ? item.trim() : ""));
  if (channels.some((item) => !item)) return null;
  const needed = app === "admin" ? "staff_hooter" : "rider_hooter";
  if (!channels.includes(needed)) return null;
  if (channels.some((item) => item !== "staff_hooter" && item !== "rider_hooter")) return null;
  return [...new Set(channels)];
}

export function parseRegisterBody(
  body: Record<string, unknown>,
  expectedApp: FcmApp,
): { ok: true; value: Omit<FcmRegisterInput, "staffId" | "riderId" | "storeId" | "cityId"> } | { ok: false; error: string } {
  const token = normalizeFcmToken(body.token);
  if (!token) return { ok: false, error: "token must be an FCM registration token." };
  let previousToken: string | undefined;
  if (body.previousToken != null && body.previousToken !== "") {
    const previous = normalizeFcmToken(body.previousToken);
    if (!previous) return { ok: false, error: "previousToken must be an FCM registration token." };
    previousToken = previous;
  }
  if (body.transport !== "fcm") return { ok: false, error: "transport must be fcm." };
  if (body.platform !== "android") return { ok: false, error: "platform must be android." };
  const app = parseFcmApp(body.app);
  if (app !== expectedApp) return { ok: false, error: `app must be ${expectedApp}.` };
  const deviceId = parseDeviceId(body.deviceId);
  if (!deviceId) return { ok: false, error: "deviceId must be a UUID." };
  if (body.hooterCapable !== true) return { ok: false, error: "hooterCapable must be true." };
  const channels = parseChannels(body.channels, expectedApp);
  if (!channels) return { ok: false, error: `channels must include ${expectedApp === "admin" ? "staff_hooter" : "rider_hooter"}.` };
  const appVersion = typeof body.appVersion === "string" ? body.appVersion.trim().slice(0, 40) : "";
  if (!appVersion) return { ok: false, error: "appVersion is required." };
  return {
    ok: true,
    value: { token, previousToken, transport: "fcm", platform: "android", app, deviceId, hooterCapable: true, channels, appVersion },
  };
}

export function adminScopeFromLogin(staffStoreId: number | null): { storeId: number; cityId: number } {
  const scope = staffAlertScopeForAdmin({ staffStoreId, cityId: 0, storeId: 0 });
  let cityId = scope.cityId;
  if (scope.storeId > 0) {
    const store = getSqlite().prepare("SELECT city_id as cityId FROM stores WHERE id = ?").get(scope.storeId) as { cityId: number } | undefined;
    cityId = store?.cityId || 0;
  }
  return { storeId: scope.storeId, cityId };
}

type TokenOwnerRow = {
  id: number;
  app: string;
  deviceId: string;
  staffId: number | null;
  riderId: number | null;
};

function sameAccount(row: TokenOwnerRow, input: FcmRegisterInput): boolean {
  if (row.app !== input.app || row.deviceId !== input.deviceId) return false;
  if (input.app === "admin") return row.staffId === input.staffId;
  return row.riderId === input.riderId;
}

export function saveFcmToken(input: FcmRegisterInput): { ok: true } | { ok: false; code: string; error: string } {
  if (input.app === "admin" && !input.staffId) return { ok: false, code: "unauthorized", error: "Sign in required." };
  if (input.app === "rider" && !input.riderId) return { ok: false, code: "unauthorized", error: "Rider sign-in required." };
  const sqlite = getSqlite();
  const now = nowIso();
  const channels = JSON.stringify(input.channels);
  const taken = sqlite
    .prepare("SELECT id, app, device_id as deviceId, staff_id as staffId, rider_id as riderId FROM fcm_push_tokens WHERE token = ?")
    .get(input.token) as TokenOwnerRow | undefined;
  if (taken && !(taken.app === input.app && taken.deviceId === input.deviceId)) {
    return { ok: false, code: "invalid", error: "token must be an FCM registration token." };
  }
  sqlite.transaction(() => {
    if (input.previousToken && input.previousToken !== input.token) {
      const previous = sqlite
        .prepare("SELECT id, app, device_id as deviceId, staff_id as staffId, rider_id as riderId FROM fcm_push_tokens WHERE token = ?")
        .get(input.previousToken) as TokenOwnerRow | undefined;
      if (previous && sameAccount(previous, input)) {
        sqlite.prepare("DELETE FROM fcm_push_tokens WHERE id = ?").run(previous.id);
      }
    }
    sqlite.prepare("DELETE FROM fcm_push_tokens WHERE app = ? AND device_id = ? AND token != ?").run(input.app, input.deviceId, input.token);
    const existing = sqlite
      .prepare("SELECT id FROM fcm_push_tokens WHERE app = ? AND device_id = ?")
      .get(input.app, input.deviceId) as { id: number } | undefined;
    if (existing) {
      sqlite
        .prepare(
          `UPDATE fcm_push_tokens SET token = ?, platform = 'android', transport = 'fcm', staff_id = ?, rider_id = ?,
             store_id = ?, city_id = ?, hooter_capable = 1, channels = ?, app_version = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          input.token,
          input.app === "admin" ? input.staffId : null,
          input.app === "rider" ? input.riderId : null,
          input.app === "admin" ? input.storeId : 0,
          input.app === "admin" ? input.cityId : 0,
          channels,
          input.appVersion,
          now,
          existing.id,
        );
      return;
    }
    sqlite
      .prepare(
        `INSERT INTO fcm_push_tokens (
           token, app, platform, transport, device_id, staff_id, rider_id, store_id, city_id,
           hooter_capable, channels, app_version, created_at, updated_at
         ) VALUES (?, ?, 'android', 'fcm', ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      )
      .run(
        input.token,
        input.app,
        input.deviceId,
        input.app === "admin" ? input.staffId : null,
        input.app === "rider" ? input.riderId : null,
        input.app === "admin" ? input.storeId : 0,
        input.app === "admin" ? input.cityId : 0,
        channels,
        input.appVersion,
        now,
        now,
      );
  })();
  return { ok: true };
}

export function removeFcmToken(input: { token: string; deviceId: string; staffId: number | null; riderId: number | null; app: FcmApp }): boolean {
  const sqlite = getSqlite();
  const row = sqlite
    .prepare("SELECT id, staff_id as staffId, rider_id as riderId, app FROM fcm_push_tokens WHERE token = ? AND device_id = ?")
    .get(input.token, input.deviceId) as { id: number; staffId: number | null; riderId: number | null; app: string } | undefined;
  if (!row || row.app !== input.app) return false;
  const owns =
    (input.app === "admin" && input.staffId != null && row.staffId === input.staffId) ||
    (input.app === "rider" && input.riderId != null && row.riderId === input.riderId);
  if (!owns) return false;
  sqlite.prepare("DELETE FROM fcm_push_tokens WHERE id = ?").run(row.id);
  return true;
}

export function forgetFcmToken(token: string): void {
  const result = getSqlite().prepare("DELETE FROM fcm_push_tokens WHERE token = ?").run(token);
  if (result.changes > 0) console.info("[fcm] removed unregistered device");
}

export function riderHasFcmHooter(riderId: number): boolean {
  const row = getSqlite()
    .prepare("SELECT 1 as n FROM fcm_push_tokens WHERE app = 'rider' AND rider_id = ? AND hooter_capable = 1 LIMIT 1")
    .get(riderId) as { n: number } | undefined;
  return Boolean(row);
}

export function deleteFcmTokensForRider(riderId: number): void {
  getSqlite().prepare("DELETE FROM fcm_push_tokens WHERE rider_id = ?").run(riderId);
}
