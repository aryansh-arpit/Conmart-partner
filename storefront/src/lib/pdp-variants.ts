import { sameStorefrontImage, storefrontImageSrc } from "./storefront-image";

export type VariantOptionMap = Record<string, string>;

export type PdpVariant = {
  id: number;
  name: string;
  sku: string;
  brand?: string;
  size?: string;
  grade?: string;
  pricePaise: number;
  comparePaise: number | null;
  qty: number;
  imageUrl?: string | null;
  title?: string;
  optionsJson?: string | null;
  attributes?: Record<string, string> | string | null;
};

export type OptionAxisKind = "color" | "finish" | "light" | "size" | "option";

export type VariantAxis = {
  key: string;
  label: string;
  kind: OptionAxisKind;
  values: string[];
};

export type VisualSwatch =
  | { kind: "color"; color: string; border?: string }
  | { kind: "finish"; background: string; border?: string }
  | { kind: "light"; color: string; glow: string }
  | { kind: "image"; src: string }
  | { kind: "none" };

const COLOR_SWATCHES: Record<string, { color: string; border?: string }> = {
  yellow: { color: "#F5C518" },
  green: { color: "#2E8B57" },
  red: { color: "#C62828" },
  blue: { color: "#1E5AA8" },
  white: { color: "#F7F7F5", border: "#D5D7D3" },
  ivory: { color: "#FFFFF0", border: "#D9D3C1" },
  cream: { color: "#F3E6C4", border: "#D8C9A4" },
  grey: { color: "#8A8F8C" },
  gray: { color: "#8A8F8C" },
  black: { color: "#1A1A1A" },
  brown: { color: "#6B4226" },
  orange: { color: "#E07A2F" },
  pink: { color: "#D46A8A" },
  beige: { color: "#D8C7A8", border: "#C4B08C" },
  navy: { color: "#1B3A4B" },
};

const FINISH_SWATCHES: Record<string, { background: string; border?: string }> = {
  black: { background: "linear-gradient(145deg,#4a4a4a,#111111)" },
  "matte black": { background: "linear-gradient(145deg,#2c2c2c,#0d0d0d)" },
  grey: { background: "linear-gradient(145deg,#c5c8c6,#7d8380)" },
  gray: { background: "linear-gradient(145deg,#c5c8c6,#7d8380)" },
  chrome: { background: "linear-gradient(145deg,#f7f9fb,#b7c0c8 42%,#eef2f6 58%,#8b96a1)" },
  "brushed gold": { background: "linear-gradient(145deg,#f3e0a8,#c9a24a 48%,#f0d78a 62%,#a67c2d)" },
  gold: { background: "linear-gradient(145deg,#f6e3a1,#d4af37 50%,#f0d78c 64%,#b8860b)" },
  "anodized silver": { background: "linear-gradient(145deg,#f2f4f6,#c5ccd3 45%,#e8edf1 58%,#9aa3ab)" },
  silver: { background: "linear-gradient(145deg,#f4f6f8,#c0c6cc 48%,#eceff2 60%,#9aa1a8)" },
  "special finish": { background: "linear-gradient(145deg,#d9c7a3,#8d7a55 50%,#cbb892)" },
  "stainless steel": { background: "linear-gradient(145deg,#e8ecef,#aeb6bd 46%,#dfe4e8 60%,#8d969e)" },
  ss: { background: "linear-gradient(145deg,#e8ecef,#aeb6bd 46%,#dfe4e8 60%,#8d969e)" },
  brass: { background: "linear-gradient(145deg,#f0d48a,#c4a15a 50%,#e6c878 64%,#8d6b2d)" },
  "antique brass": { background: "linear-gradient(145deg,#c4a36a,#7a5a32 52%,#b0894f)" },
  "rose gold": { background: "linear-gradient(145deg,#f3cfc4,#c9897a 50%,#e8b7aa 64%,#a86b5d)" },
  nickel: { background: "linear-gradient(145deg,#ece8df,#b7b1a4 50%,#d9d3c7)" },
  bronze: { background: "linear-gradient(145deg,#c49a6c,#7a5433 50%,#b07d4e)" },
  white: { background: "linear-gradient(145deg,#ffffff,#ecece8)", border: "#D5D7D3" },
};

const LIGHT_SWATCHES: Record<string, { color: string; glow: string; label: string }> = {
  "warm white": { color: "#F0C27A", glow: "#F6D7A4", label: "Warm White" },
  "3000k": { color: "#F0C27A", glow: "#F6D7A4", label: "Warm White" },
  "neutral white": { color: "#F3E4C4", glow: "#F7EED8", label: "Neutral White" },
  "4000k": { color: "#F3E4C4", glow: "#F7EED8", label: "Neutral White" },
  "cool white": { color: "#E4EEF6", glow: "#F4F8FB", label: "Cool White" },
  "6500k": { color: "#E4EEF6", glow: "#F4F8FB", label: "Cool White" },
  daylight: { color: "#E4EEF6", glow: "#F4F8FB", label: "Cool White" },
};

const SIZE_AXES = new Set(["size", "length", "wattage", "weight", "pack", "capacity"]);
const FINISH_AXES = new Set(["finish", "finishes", "metal", "hardware"]);
const COLOR_AXES = new Set(["color", "colour", "paint", "shade"]);
const LIGHT_AXES = new Set(["light", "cct", "temperature", "tone", "kelvin"]);

function clean(value: string | null | undefined): string {
  return (value || "").replace(/\s+/g, " ").trim();
}

function keyOf(value: string): string {
  return clean(value).toLowerCase();
}

function titleCase(value: string): string {
  const trimmed = clean(value);
  if (!trimmed) return "";
  if (/^\d/.test(trimmed) || /k$/i.test(trimmed)) return trimmed;
  return trimmed.replace(/\b([a-z])/g, (char) => char.toUpperCase());
}

function parseJsonOptions(raw: string | null | undefined): VariantOptionMap {
  const text = clean(raw);
  if (!text) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    return optionsFromUnknown(parsed);
  } catch {
    return {};
  }
}

function optionsFromUnknown(value: unknown): VariantOptionMap {
  const out: VariantOptionMap = {};
  if (!value) return out;
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string" && clean(item)) out.Option = clean(item);
      else if (item && typeof item === "object") {
        const row = item as { name?: unknown; label?: unknown; value?: unknown; option?: unknown };
        const axis = clean(String(row.name || row.label || row.option || ""));
        const option = clean(String(row.value ?? ""));
        if (axis && option) out[titleCase(axis)] = option;
      }
    }
    return out;
  }
  if (typeof value === "object") {
    for (const [axis, option] of Object.entries(value as Record<string, unknown>)) {
      const label = titleCase(axis);
      const text = clean(String(option ?? ""));
      if (label && text) out[label] = text;
    }
  }
  return out;
}

function looksLikeSize(value: string): boolean {
  const text = keyOf(value);
  if (!text) return false;
  return (
    /\b\d+(\.\d+)?\s*(mm|cm|mtr|m|kg|g|gms|l|ltr|ml|pcs|pc|inch|in|ft|w|watt|watts)\b/.test(text) ||
    /^\d+(\.\d+)?\s*(mm|cm|m|kg|g|l|ml|w)$/.test(text) ||
    /^\d+\s*[x×]\s*\d+/.test(text)
  );
}

function looksLikeLight(value: string): boolean {
  const text = keyOf(value);
  return Boolean(LIGHT_SWATCHES[text] || /\b(3000|4000|6500)\s*k\b/.test(text) || /\b(warm|neutral|cool)\s*white\b/.test(text));
}

function looksLikeFinish(value: string): boolean {
  const text = keyOf(value);
  return Boolean(FINISH_SWATCHES[text] || /\b(finish|chrome|brass|anodized|stainless|matte)\b/.test(text));
}

function looksLikeColor(value: string): boolean {
  return Boolean(COLOR_SWATCHES[keyOf(value)]);
}

function classifyToken(token: string): { axis: string; value: string } | null {
  const value = clean(token);
  if (!value) return null;
  if (looksLikeLight(value)) return { axis: "Light tone", value: LIGHT_SWATCHES[keyOf(value)]?.label || titleCase(value) };
  if (looksLikeSize(value)) return { axis: "Size", value };
  if (looksLikeFinish(value) && !looksLikeColor(value)) return { axis: "Finish", value: titleCase(value) };
  if (looksLikeColor(value) && looksLikeFinish(value)) return { axis: "Finish", value: titleCase(value) };
  if (looksLikeColor(value)) return { axis: "Color", value: titleCase(value) };
  if (looksLikeFinish(value)) return { axis: "Finish", value: titleCase(value) };
  return { axis: "Option", value };
}

function splitName(name: string): string[] {
  return clean(name)
    .split(/\s*(?:\/|\||·|,| - | – | — )\s*/)
    .map(clean)
    .filter(Boolean);
}

export function variantOptions(variant: PdpVariant): VariantOptionMap {
  const options: VariantOptionMap = {
    ...parseJsonOptions(variant.optionsJson),
    ...optionsFromUnknown(variant.attributes),
  };
  const size = clean(variant.size);
  const grade = clean(variant.grade);
  const name = clean(variant.title || variant.name);
  if (size && !options.Size) options.Size = size;
  if (grade) {
    if (looksLikeFinish(grade) && !options.Finish) options.Finish = titleCase(grade);
    else if (looksLikeColor(grade) && !options.Color) options.Color = titleCase(grade);
    else if (looksLikeLight(grade) && !options["Light tone"]) options["Light tone"] = titleCase(grade);
    else if (!options.Grade) options.Grade = grade;
  }
  if (name && name.toLowerCase() !== "standard" && name.toLowerCase() !== "custom size") {
    const parts = splitName(name);
    if (parts.length > 1) {
      for (const part of parts) {
        const classified = classifyToken(part);
        if (classified && !options[classified.axis]) options[classified.axis] = classified.value;
      }
    } else if (!options.Finish && !options.Color && !options.Size && !options.Option && !options["Light tone"]) {
      const classified = classifyToken(name);
      if (classified) options[classified.axis] = classified.value;
    } else if (size && name.toLowerCase() !== size.toLowerCase() && !options.Finish && !options.Color && !options.Option) {
      const classified = classifyToken(name);
      if (classified && classified.axis !== "Size") options[classified.axis] = classified.value;
    }
  }
  return options;
}

function axisKind(label: string, values: string[]): OptionAxisKind {
  const key = keyOf(label);
  if (LIGHT_AXES.has(key) || values.every(looksLikeLight)) return "light";
  if (FINISH_AXES.has(key) || (values.some(looksLikeFinish) && values.every((value) => looksLikeFinish(value) || looksLikeColor(value)))) return "finish";
  if (COLOR_AXES.has(key) || values.every(looksLikeColor)) return "color";
  if (SIZE_AXES.has(key) || key === "grade" || values.every(looksLikeSize)) return "size";
  if (values.every((value) => looksLikeFinish(value) || looksLikeColor(value))) return values.some(looksLikeFinish) ? "finish" : "color";
  if (values.every(looksLikeLight)) return "light";
  return "option";
}

function axisLabel(kind: OptionAxisKind, source: string): string {
  if (kind === "finish") return "Finish";
  if (kind === "color") return "Color";
  if (kind === "light") return "Light tone";
  if (kind === "size") return source === "Grade" ? "Grade" : titleCase(source) || "Size";
  if (source === "Option" || !source) return "Option";
  return titleCase(source);
}

export function groupVariantAxes(variants: PdpVariant[]): VariantAxis[] {
  if (variants.length < 2) return [];
  const maps = variants.map((variant) => variantOptions(variant));
  const keys = new Set<string>();
  for (const map of maps) for (const key of Object.keys(map)) keys.add(key);
  const axes: VariantAxis[] = [];
  for (const key of keys) {
    const values: string[] = [];
    const seen = new Set<string>();
    for (const map of maps) {
      const value = clean(map[key]);
      if (!value) continue;
      const id = keyOf(value);
      if (seen.has(id)) continue;
      seen.add(id);
      values.push(value);
    }
    if (values.length < 2) continue;
    const kind = axisKind(key, values);
    axes.push({ key, label: axisLabel(kind, key), kind, values });
  }
  const order = ["Finish", "Color", "Light tone", "Size", "Length", "Wattage", "Weight", "Pack", "Grade", "Option"];
  axes.sort((a, b) => {
    const ai = order.indexOf(a.label);
    const bi = order.indexOf(b.label);
    return (ai < 0 ? 50 : ai) - (bi < 0 ? 50 : bi) || a.label.localeCompare(b.label);
  });
  if (!axes.length) {
    const values = variants.map((variant) => clean(variant.title || variant.name) || variant.sku || `Option ${variant.id}`);
    if (new Set(values.map(keyOf)).size > 1) {
      axes.push({ key: "Option", label: "Option", kind: axisKind("Option", values), values });
    }
  }
  return axes;
}

export function selectedOptionsFor(variant: PdpVariant, axes: VariantAxis[]): VariantOptionMap {
  const options = variantOptions(variant);
  const selected: VariantOptionMap = {};
  for (const axis of axes) {
    selected[axis.key] = options[axis.key] || (axis.key === "Option" ? clean(variant.title || variant.name) : "") || axis.values[0];
  }
  return selected;
}

export function findVariantForOptions(variants: PdpVariant[], selected: VariantOptionMap, preferredId?: number): PdpVariant | undefined {
  const keys = Object.keys(selected).filter((key) => clean(selected[key]));
  const matches = variants.filter((variant) => {
    const options = variantOptions(variant);
    return keys.every((key) => {
      const actual = options[key] || (key === "Option" ? clean(variant.title || variant.name) : "");
      return keyOf(actual) === keyOf(selected[key]);
    });
  });
  if (!matches.length) {
    const fallbackKey = keys[keys.length - 1];
    const loose = fallbackKey
      ? variants.filter((variant) => {
          const options = variantOptions(variant);
          const actual = options[fallbackKey] || (fallbackKey === "Option" ? clean(variant.title || variant.name) : "");
          return keyOf(actual) === keyOf(selected[fallbackKey]);
        })
      : variants;
    return loose.find((variant) => variant.qty > 0) || loose[0] || variants.find((variant) => variant.id === preferredId) || variants[0];
  }
  return matches.find((variant) => variant.id === preferredId) || matches.find((variant) => variant.qty > 0) || matches[0];
}

export function optionIsOutOfStock(variants: PdpVariant[], selected: VariantOptionMap, axisKey: string, value: string): boolean {
  const trial = { ...selected, [axisKey]: value };
  const match = findVariantForOptions(variants, trial);
  if (!match) return true;
  const options = variantOptions(match);
  const actual = options[axisKey] || (axisKey === "Option" ? clean(match.title || match.name) : "");
  if (keyOf(actual) !== keyOf(value)) {
    return variants
      .filter((variant) => {
        const row = variantOptions(variant);
        const label = row[axisKey] || (axisKey === "Option" ? clean(variant.title || variant.name) : "");
        return keyOf(label) === keyOf(value);
      })
      .every((variant) => variant.qty <= 0);
  }
  return match.qty <= 0 && variants.filter((variant) => {
    const row = variantOptions(variant);
    return keyOf(row[axisKey] || "") === keyOf(value);
  }).every((variant) => variant.qty <= 0);
}

export function savingsPercent(pricePaise: number, comparePaise: number | null | undefined): number {
  if (!comparePaise || comparePaise <= pricePaise) return 0;
  return Math.round((1 - pricePaise / comparePaise) * 100);
}

export function visualSwatch(value: string, kind: OptionAxisKind, imageUrl?: string | null): VisualSwatch {
  const image = storefrontImageSrc(imageUrl);
  if (image) return { kind: "image", src: image };
  const key = keyOf(value);
  if (kind === "light" || looksLikeLight(value)) {
    const tone = LIGHT_SWATCHES[key] || (key.includes("3000") || key.includes("warm") ? LIGHT_SWATCHES["warm white"] : key.includes("4000") || key.includes("neutral") ? LIGHT_SWATCHES["neutral white"] : key.includes("6500") || key.includes("cool") ? LIGHT_SWATCHES["cool white"] : null);
    if (tone) return { kind: "light", color: tone.color, glow: tone.glow };
  }
  if (kind === "finish" || looksLikeFinish(value)) {
    const finish = FINISH_SWATCHES[key];
    if (finish) return { kind: "finish", background: finish.background, border: finish.border };
  }
  if (kind === "color" || looksLikeColor(value)) {
    const color = COLOR_SWATCHES[key];
    if (color) return { kind: "color", color: color.color, border: color.border };
  }
  if (FINISH_SWATCHES[key]) return { kind: "finish", background: FINISH_SWATCHES[key].background, border: FINISH_SWATCHES[key].border };
  if (COLOR_SWATCHES[key]) return { kind: "color", color: COLOR_SWATCHES[key].color, border: COLOR_SWATCHES[key].border };
  return { kind: "none" };
}

export function variantImageFor(
  variant: PdpVariant | undefined,
  productImages: Array<{ url: string }>,
): string | null {
  if (!variant) return null;
  const own = storefrontImageSrc(variant.imageUrl);
  if (own) return own;
  const sku = clean(variant.sku).toLowerCase();
  if (sku.length >= 3) {
    const hit = productImages.find((image) => image.url.toLowerCase().includes(sku));
    if (hit) return storefrontImageSrc(hit.url);
  }
  const tokens = [variant.grade, variant.name, variant.title, variant.size]
    .map((value) => keyOf(value || ""))
    .filter((value) => value.length >= 3);
  for (const token of tokens) {
    const slug = token.replace(/[^a-z0-9]+/g, "-");
    const hit = productImages.find((image) => {
      const path = image.url.toLowerCase();
      return path.includes(token) || (slug && path.includes(slug));
    });
    if (hit) return storefrontImageSrc(hit.url);
  }
  return null;
}

export function cartLineForVariant<T extends { variantId: number }>(lines: T[], variantId: number): T | undefined {
  return lines.find((line) => line.variantId === variantId);
}

export function imagesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  return sameStorefrontImage(a, b);
}
