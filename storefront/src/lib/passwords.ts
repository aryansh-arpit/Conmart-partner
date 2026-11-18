import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { hashSync, verifySync } from "@node-rs/argon2";

const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export function hashPassword(password: string): string {
  return hashSync(password, ARGON);
}

export function verifyPassword(password: string, stored: string): boolean {
  if (stored.startsWith("$argon2")) {
    try {
      return verifySync(stored, password);
    } catch {
      return false;
    }
  }
  const [salt, hash] = stored.split(":");
  if (!salt || !hash || salt.length < 16) return false;
  const actual = scryptSync(password, salt, 32);
  const expected = Buffer.from(hash, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function passwordNeedsUpgrade(stored: string): boolean {
  return !stored.startsWith("$argon2");
}

export function randomId(bytes = 24): string {
  return randomBytes(bytes).toString("hex");
}
