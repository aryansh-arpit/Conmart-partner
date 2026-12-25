import { createHash, createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { randomId } from "./passwords";

export type StoredMedia = { url: string; storage: "s3" | "local"; key: string };

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export function mediaBackend(): "s3" | "local" {
  if (process.env.S3_BUCKET && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) return "s3";
  return "local";
}

export function uploadRoot(): string {
  const dir = process.env.UPLOAD_DIR || path.join(process.cwd(), "data", "uploads");
  return path.resolve(/*turbopackIgnore: true*/ dir);
}

function safeName(filename: string): string {
  const base = path.basename(filename).toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-|-$/g, "");
  return (base || "image").slice(0, 80);
}

function extFor(contentType: string, filename: string): string {
  if (contentType === "image/png") return ".png";
  if (contentType === "image/webp") return ".webp";
  if (contentType === "image/gif") return ".gif";
  if (contentType === "image/jpeg") return ".jpg";
  const ext = path.extname(filename).toLowerCase();
  if ([".png", ".webp", ".gif", ".jpg", ".jpeg"].includes(ext)) return ext === ".jpeg" ? ".jpg" : ext;
  return ".jpg";
}

function sha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmacRaw(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function amzStamp(now: Date): { amz: string; date: string } {
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amz, date: amz.slice(0, 8) };
}

export function awsRegion(): string {
  return process.env.AWS_REGION || "ap-south-1";
}

type SignedPut = { url: string; headers: Record<string, string> };

export function signS3Put(input: { bucket: string; key: string; body: Buffer; contentType: string; now?: Date }): SignedPut {
  const region = awsRegion();
  const accessKey = process.env.AWS_ACCESS_KEY_ID || "";
  const secret = process.env.AWS_SECRET_ACCESS_KEY || "";
  const session = process.env.AWS_SESSION_TOKEN || "";
  const { amz, date } = amzStamp(input.now || new Date());
  const host = `${input.bucket}.s3.${region}.amazonaws.com`;
  const payloadHash = sha256Hex(input.body);
  const canonicalUri = `/${input.key.split("/").map(encodeRfc3986).join("/")}`;
  const headerMap: Record<string, string> = {
    host,
    "content-type": input.contentType,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amz,
  };
  if (session) headerMap["x-amz-security-token"] = session;
  const names = Object.keys(headerMap).sort();
  const canonicalHeaders = names.map((name) => `${name}:${headerMap[name].trim()}\n`).join("");
  const signedHeaders = names.join(";");
  const canonical = ["PUT", canonicalUri, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const scope = `${date}/${region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amz, scope, sha256Hex(canonical)].join("\n");
  const signingKey = hmacRaw(hmacRaw(hmacRaw(hmacRaw(`AWS4${secret}`, date), region), "s3"), "aws4_request");
  const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return {
    url: `https://${host}${canonicalUri}`,
    headers: {
      authorization,
      "content-type": input.contentType,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amz,
      ...(session ? { "x-amz-security-token": session } : {}),
    },
  };
}

export function presignPut(input: { key: string; contentType: string; expiresSec?: number; now?: Date }): string | null {
  if (mediaBackend() !== "s3") return null;
  const bucket = process.env.S3_BUCKET || "";
  const region = awsRegion();
  const accessKey = process.env.AWS_ACCESS_KEY_ID || "";
  const secret = process.env.AWS_SECRET_ACCESS_KEY || "";
  const { amz, date } = amzStamp(input.now || new Date());
  const host = `${bucket}.s3.${region}.amazonaws.com`;
  const canonicalUri = `/${input.key.split("/").map(encodeRfc3986).join("/")}`;
  const scope = `${date}/${region}/s3/aws4_request`;
  const expires = String(Math.min(3600, Math.max(60, input.expiresSec || 900)));
  const credential = `${accessKey}/${scope}`;
  const query = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", credential],
    ["X-Amz-Date", amz],
    ["X-Amz-Expires", expires],
    ["X-Amz-SignedHeaders", "content-type;host"],
  ]
    .map(([key, value]) => `${encodeRfc3986(key)}=${encodeRfc3986(value)}`)
    .join("&");
  const canonicalHeaders = `content-type:${input.contentType}\nhost:${host}\n`;
  const canonical = ["PUT", canonicalUri, query, canonicalHeaders, "content-type;host", "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amz, scope, sha256Hex(canonical)].join("\n");
  const signingKey = hmacRaw(hmacRaw(hmacRaw(hmacRaw(`AWS4${secret}`, date), region), "s3"), "aws4_request");
  const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  return `https://${host}${canonicalUri}?${query}&X-Amz-Signature=${signature}`;
}

function publicS3Url(key: string): string {
  const cdn = (process.env.CDN_BASE_URL || "").replace(/\/$/, "");
  if (cdn) return `${cdn}/${key}`;
  const bucket = process.env.S3_BUCKET || "";
  return `https://${bucket}.s3.${awsRegion()}.amazonaws.com/${key.split("/").map(encodeRfc3986).join("/")}`;
}

function writeLocal(key: string, bytes: Buffer): StoredMedia {
  const root = uploadRoot();
  const target = path.resolve(/*turbopackIgnore: true*/ root, key);
  if (!target.startsWith(root + path.sep)) throw new Error("Upload path is not allowed.");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes);
  return { url: `/uploads/${key}`, storage: "local", key };
}

export async function storeMedia(input: { bytes: Buffer; contentType: string; folder: "products" | "pod" | "banners" | "pickup" | "categories"; filename: string }): Promise<StoredMedia> {
  const contentType = (input.contentType || "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED.has(contentType)) throw new Error("Upload a JPEG, PNG or WebP image.");
  if (!input.bytes.length) throw new Error("That image is empty.");
  if (input.bytes.length > 6 * 1024 * 1024) throw new Error("Images must be 6 MB or smaller.");
  const key = `${input.folder}/${randomId(8)}${extFor(contentType, input.filename)}`;
  if (mediaBackend() !== "s3") return writeLocal(key, input.bytes);
  const bucket = process.env.S3_BUCKET || "";
  const signed = signS3Put({ bucket, key, body: input.bytes, contentType });
  const response = await fetch(signed.url, { method: "PUT", headers: signed.headers, body: new Uint8Array(input.bytes) });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`S3 upload failed (${response.status}). ${detail.slice(0, 180)}`);
  }
  return { url: publicS3Url(key), storage: "s3", key };
}

/** Pickup photos go to OPS_PHOTO_DIR when that env is set, otherwise the normal media store. */
export async function storePickupPhoto(bytes: Buffer, contentType: string): Promise<string> {
  const type = (contentType || "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED.has(type)) throw new Error("Upload a JPEG, PNG or WebP image.");
  if (!bytes.length) throw new Error("That image is empty.");
  if (bytes.length > 6 * 1024 * 1024) throw new Error("Images must be 6 MB or smaller.");
  const opsExt = type === "image/png" ? "png" : type === "image/webp" ? "webp" : type === "image/jpeg" ? "jpg" : "";
  const configured = process.env.OPS_PHOTO_DIR?.trim();
  if (configured && opsExt) {
    const name = `${randomId(16)}.${opsExt}`;
    const dir = path.resolve(/*turbopackIgnore: true*/ configured);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(/*turbopackIgnore: true*/ dir, name), bytes);
    return `/api/ops/photos/${name}`;
  }
  const stored = await storeMedia({ bytes, contentType: type, folder: "pickup", filename: "pickup.jpg" });
  return stored.url;
}

export function resolveUpload(parts: string[]): { file: string; contentType: string } | null {
  if (!parts.length || parts.some((part) => part === "" || part === "." || part === ".." || part.includes("\0"))) return null;
  const root = uploadRoot();
  const target = path.resolve(/*turbopackIgnore: true*/ root, ...parts);
  if (!target.startsWith(root + path.sep)) return null;
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return null;
  const ext = path.extname(target).toLowerCase();
  const contentType =
    ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : ext === ".gif" ? "image/gif" : "image/jpeg";
  return { file: target, contentType };
}
