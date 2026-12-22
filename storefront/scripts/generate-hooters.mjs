#!/usr/bin/env node
/**
 * Original Conmart hooter WAVs. No third-party samples.
 * 16-bit PCM mono, loopable, well under 30 s and 300 KB.
 *
 *   node scripts/generate-hooters.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RATE = 22050;
const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "sounds");

function writeWav(file, samples) {
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const clipped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clipped * 32767), 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}

function stats(samples) {
  let peak = 0;
  let sumSq = 0;
  let zc = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = samples[i];
    peak = Math.max(peak, Math.abs(v));
    sumSq += v * v;
    if (i > 0 && ((samples[i - 1] >= 0 && v < 0) || (samples[i - 1] < 0 && v >= 0))) zc += 1;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  return {
    peak,
    rms,
    peakDb: 20 * Math.log10(peak || 1e-12),
    rmsDb: 20 * Math.log10(rms || 1e-12),
    zcr: zc / samples.length,
    seconds: samples.length / RATE,
    bytes: 44 + samples.length * 2,
    seam: Math.abs(samples[0] - samples[samples.length - 1]),
  };
}

function fadeSeam(samples, fadeSamples) {
  const n = samples.length;
  const fade = Math.min(fadeSamples, Math.floor(n / 8));
  for (let i = 0; i < fade; i += 1) {
    const w = i / fade;
    const mixed = samples[i] * w + samples[n - fade + i] * (1 - w);
    samples[i] = mixed;
    samples[n - fade + i] = mixed;
  }
  samples[0] = 0;
  samples[n - 1] = 0;
  return samples;
}

function softClip(x) {
  return Math.tanh(x);
}

/** Warehouse: clear two-tone horn. Integer cycles so the loop point has no step. */
function warehouseHooter() {
  const seconds = 2.4;
  const n = Math.round(RATE * seconds);
  const samples = new Float64Array(n);
  const low = 420;
  const high = 500;
  const toneSamples = Math.round(RATE * 0.3);
  for (let i = 0; i < n; i += 1) {
    const freq = Math.floor(i / toneSamples) % 2 === 0 ? low : high;
    const local = i % toneSamples;
    const phase = 2 * Math.PI * freq * (local / RATE);
    const horn = 0.78 * Math.sin(phase) + 0.16 * Math.sin(2 * phase) + 0.06 * Math.sin(3 * phase);
    const edge = Math.min(local, toneSamples - 1 - local);
    const fade = Math.min(1, edge / Math.round(RATE * 0.008));
    samples[i] = horn * fade;
  }
  return samples;
}

function scaleToLufs(samples, targetLufs) {
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    peak = Math.max(peak, Math.abs(samples[i]));
    sumSq += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSq / samples.length) || 1;
  const current = 20 * Math.log10(rms) - 0.691;
  const gain = 10 ** ((targetLufs - current) / 20);
  const peakLimit = 0.89;
  const safe = peak * gain > peakLimit ? peakLimit / peak : gain;
  for (let i = 0; i < samples.length; i += 1) samples[i] *= safe;
  return samples;
}

/** Rider: faster, sharper siren, mastered louder with peak near 0 dBFS. */
function riderHooter() {
  const seconds = 2.0;
  const n = Math.round(RATE * seconds);
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const t = i / RATE;
    const sweep = 0.5 + 0.5 * Math.sin(2 * Math.PI * 3.2 * t);
    const freq = 780 + sweep * 920;
    const phase = 2 * Math.PI * freq * t;
    const yelp = Math.sin(phase) + 0.55 * Math.sin(2 * phase) + 0.28 * Math.sin(3 * phase) + 0.12 * Math.sin(5 * phase);
    const pulse = 0.55 + 0.45 * Math.sin(2 * Math.PI * 8 * t);
    raw[i] = yelp * pulse;
  }
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i += 1) {
    peak = Math.max(peak, Math.abs(raw[i]));
    sumSq += raw[i] * raw[i];
  }
  const rms = Math.sqrt(sumSq / n) || 1;
  const targetPeak = 0.97;
  const targetRms = 0.38;
  const gain = Math.min(targetPeak / peak, (targetRms / rms) * 1.15);
  const samples = new Float64Array(n);
  for (let i = 0; i < n; i += 1) samples[i] = softClip(raw[i] * gain * 1.35);
  peak = 0;
  for (let i = 0; i < n; i += 1) peak = Math.max(peak, Math.abs(samples[i]));
  const norm = 0.97 / (peak || 1);
  for (let i = 0; i < n; i += 1) samples[i] *= norm;
  fadeSeam(samples, Math.round(RATE * 0.008));
  return samples;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const warehouse = scaleToLufs(warehouseHooter(), -9);
const warehousePath = path.join(OUT_DIR, "hooter_order.wav");
const riderPath = path.join(OUT_DIR, "hooter_rider.wav");
writeWav(warehousePath, warehouse);
const rider = fs.existsSync(riderPath) ? null : riderHooter();
if (rider) writeWav(riderPath, rider);

function readWav(file) {
  const buf = fs.readFileSync(file);
  const n = buf.readUInt32LE(40) / 2;
  const samples = new Float64Array(n);
  for (let i = 0; i < n; i += 1) samples[i] = buf.readInt16LE(44 + i * 2) / 32767;
  return samples;
}
const w = stats(warehouse);
const r = stats(readWav(riderPath));
function report(name, s) {
  console.log(
    `${name}: ${s.seconds.toFixed(2)}s  ${s.bytes} bytes  peak=${s.peak.toFixed(4)} (${s.peakDb.toFixed(2)} dBFS)  rms=${s.rms.toFixed(4)} (${s.rmsDb.toFixed(2)} dBFS)  zcr=${s.zcr.toFixed(4)}  seam=${s.seam.toFixed(6)}`,
  );
}
report("hooter_order.wav", w);
report("hooter_rider.wav", r);
if (w.bytes > 300_000 || r.bytes > 300_000) throw new Error("WAV exceeds 300 KB");
if (w.seconds >= 30 || r.seconds >= 30) throw new Error("WAV is not under 30 seconds");
if (w.peak >= 1) throw new Error("warehouse hooter clipped");
if (r.peak < 0.9) throw new Error("rider peak is not near 0 dBFS");
if (r.rms <= w.rms) throw new Error("rider file is not louder than the warehouse file");
if (w.seam > 0.002 || r.seam > 0.002) throw new Error("loop seam is not click-free");
