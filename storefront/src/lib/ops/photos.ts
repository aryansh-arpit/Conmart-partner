import fs from "node:fs";
import path from "node:path";
import { randomId } from "../passwords";
import { OpsError } from "./errors";

const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function photosDir(): string {
  const configured = process.env.OPS_PHOTO_DIR?.trim();
  if (!configured) return path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "ops-photos");
  return path.resolve(/*turbopackIgnore: true*/ configured);
}

export function cleanPhotoUrl(raw: string): string {
  const value = raw.trim().slice(0, 500);
  if (!value) return "";
  if (/^\/api\/ops\/photos\/[a-f0-9]{32}\.(jpg|png|webp)$/.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") throw new OpsError("photo");
    return url.toString().slice(0, 500);
  } catch (error) {
    if (error instanceof OpsError) throw error;
    throw new OpsError("photo");
  }
}

function sniff(buf: Buffer, ext: string): boolean {
  if (ext === "jpg") return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8;
  if (ext === "png") return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (ext === "webp") return buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
  return false;
}

export async function saveOpsPhoto(file: File): Promise<string> {
  if (file.size <= 0 || file.size > 4 * 1024 * 1024) throw new OpsError("photo");
  const ext = TYPES[file.type];
  if (!ext) throw new OpsError("photo");
  const buf = Buffer.from(await file.arrayBuffer());
  if (!sniff(buf, ext)) throw new OpsError("photo");
  const name = `${randomId(16)}.${ext}`;
  const dir = photosDir();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(/*turbopackIgnore: true*/ dir, name), buf);
  return `/api/ops/photos/${name}`;
}

export function photoFile(name: string): string | null {
  if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(name)) return null;
  const dir = path.resolve(/*turbopackIgnore: true*/ photosDir());
  const file = path.resolve(/*turbopackIgnore: true*/ dir, name);
  if (!file.startsWith(`${dir}${path.sep}`)) return null;
  if (!fs.existsSync(/*turbopackIgnore: true*/ file)) return null;
  return file;
}
