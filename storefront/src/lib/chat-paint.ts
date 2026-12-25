import { bootstrap } from "./bootstrap";
import { getSqlite } from "./db";
import { chatProductImages } from "./product-image";
import { sellableCitySql } from "./sellable";
import { consistentComparePaise } from "./mrp-display";

export type ChatTurn = { role: "user" | "assistant"; text: string };

export type ChatShadeHit = {
  shadeCode: string;
  shadeName: string;
  family: string;
  brand: string;
  catalog: string;
  hex: string;
};

export type ChatPaintProduct = {
  id: number;
  slug: string;
  title: string;
  brand: string;
  pricePaise: number;
  comparePaise: number | null;
  image: string | null;
  imageUrl: string | null;
  inStock: boolean;
  qty: number;
  shadePicker: string;
  shadeRequired: boolean;
};

export type PaintFinishKind = "interior" | "exterior" | "enamel" | "wall" | "any";

export type PaintColourMatch = {
  key: string;
  label: string;
  families: string[];
  nameNeedles: string[];
};

export type PaintQueryIntent = {
  colour: PaintColourMatch | null;
  wantsPrimer: boolean;
  wantsFinishPaint: boolean;
  finish: PaintFinishKind;
  followUpPaint: boolean;
};

const ACCESSORY = /\b(brush|roller|tray|mixer|sandpaper|putty knife|painting accessories)\b/i;
const PRIMER = /\bprimers?\b/i;
const FINISH_WORDS =
  /\b(paint|paints|emulsion|enamel|distemper|rang|royale|tractor|apex|apcolite|interior|exterior|wall paint|finish paint|colour paint|color paint)\b/i;
const FOLLOW_UP_PAINT =
  /\b(need paint|want paint|finish paint|not primer|dont need primer|don't need primer|do not need primer|i need paint|looking for paint)\b/i;

const COLOURS: { key: string; label: string; aliases: string[]; families: string[]; nameNeedles: string[] }[] = [
  { key: "yellow", label: "yellow", aliases: ["yellow", "peela", "pila", "peele"], families: ["Yellows"], nameNeedles: ["yellow", "sunshine", "mustard", "lemon"] },
  { key: "blue", label: "blue", aliases: ["blue", "neela", "nila", "neele"], families: ["Blues"], nameNeedles: ["blue", "navy", "aqua", "sky"] },
  { key: "green", label: "green", aliases: ["green", "hara", "hare"], families: ["Greens"], nameNeedles: ["green", "mint", "olive", "sage", "pistachio"] },
  { key: "red", label: "red", aliases: ["red", "laal", "lal"], families: ["Reds"], nameNeedles: ["red", "cherry", "brick", "coral"] },
  { key: "grey", label: "grey", aliases: ["grey", "gray", "slaty"], families: ["Greys"], nameNeedles: ["grey", "gray", "charcoal", "silver", "smoke"] },
  { key: "ivory", label: "ivory", aliases: ["ivory"], families: ["Whites", "Creams"], nameNeedles: ["ivory"] },
  { key: "cream", label: "cream", aliases: ["cream"], families: ["Creams"], nameNeedles: ["cream", "butter", "magnolia", "vanilla", "almond"] },
  { key: "offwhite", label: "off-white", aliases: ["off-white", "offwhite", "off white"], families: ["Whites"], nameNeedles: ["off white", "ivory", "pearl"] },
  { key: "white", label: "white", aliases: ["white", "safed", "safaid"], families: ["Whites"], nameNeedles: ["white"] },
  { key: "pink", label: "pink", aliases: ["pink", "gulabi"], families: ["Reds"], nameNeedles: ["pink", "blush", "rose"] },
  { key: "orange", label: "orange", aliases: ["orange", "narangi", "kesari"], families: [], nameNeedles: ["orange"] },
  { key: "brown", label: "brown", aliases: ["brown", "bhoora", "bhura"], families: ["Browns"], nameNeedles: ["brown", "chocolate", "coffee", "walnut", "teak", "terracotta"] },
  { key: "purple", label: "purple", aliases: ["purple", "violet", "lavender", "jamuni"], families: ["Blues"], nameNeedles: ["lavender", "purple", "violet"] },
  { key: "black", label: "black", aliases: ["black", "kala", "kaala"], families: ["Greys"], nameNeedles: ["black"] },
];

const PREFERRED_FINISH = [
  /royale luxury emulsion/i,
  /tractor emulsion — colour/i,
  /premium emulsion paints — colour/i,
  /apex — colour/i,
  /apex ultima — colour/i,
  /apcolite premium glossy enamel/i,
  /apcolite premium satin enamel/i,
  /ace — colour/i,
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasAlias(haystack: string, alias: string): boolean {
  const needle = alias.toLowerCase();
  if (needle.includes(" ") || needle.includes("-")) {
    return haystack.includes(needle.replace(/-/g, " ")) || haystack.includes(needle);
  }
  return new RegExp(`(^|[^a-z0-9])${needle}([^a-z0-9]|$)`, "i").test(haystack);
}

export function detectPaintColour(text: string): PaintColourMatch | null {
  const haystack = normalize(text);
  if (!haystack) return null;
  for (const colour of COLOURS) {
    if (colour.aliases.some((alias) => hasAlias(haystack, alias))) {
      return { key: colour.key, label: colour.label, families: colour.families, nameNeedles: colour.nameNeedles };
    }
  }
  return null;
}

function finishKind(text: string): PaintFinishKind {
  const haystack = normalize(text);
  if (/\benamel\b/.test(haystack)) return "enamel";
  if (/\bexterior\b/.test(haystack)) return "exterior";
  if (/\binterior\b/.test(haystack) || /\bemulsion\b/.test(haystack)) return "interior";
  if (/\bwall\b/.test(haystack)) return "wall";
  return "any";
}

function asksForPrimer(text: string): boolean {
  if (!PRIMER.test(text)) return false;
  if (/\b(no|not|dont|don't|do not|without|nahi|nahin)\b.{0,24}\bprimers?\b/i.test(text)) return false;
  if (/\bprimers?\b.{0,24}\b(nahi|nahin|no)\b/i.test(text)) return false;
  if (/\bneed paint\b/i.test(text) && PRIMER.test(text)) return false;
  return true;
}

export function parsePaintQuery(question: string, history: ChatTurn[] = []): PaintQueryIntent {
  const current = question.trim();
  const wantsPrimer = asksForPrimer(current);
  const accessory = ACCESSORY.test(current);
  const followUpPaint = FOLLOW_UP_PAINT.test(current) || (!wantsPrimer && /\b(need|want|chahiye)\b.+\bpaint\b/i.test(current));
  const previousUser = [...history].reverse().find((turn) => turn.role === "user" && turn.text.trim() && turn.text.trim() !== current);
  const colour = detectPaintColour(current) || (followUpPaint && previousUser ? detectPaintColour(previousUser.text) : null);
  const finish = finishKind(current) !== "any" ? finishKind(current) : previousUser ? finishKind(previousUser.text) : "any";
  const wantsFinishPaint =
    !wantsPrimer &&
    !accessory &&
    (FINISH_WORDS.test(current) || followUpPaint || Boolean(colour && /\b(rang|colour|color)\b/i.test(current)));
  return { colour, wantsPrimer, wantsFinishPaint, finish, followUpPaint };
}

export function isPaintShadeQuestion(question: string, history: ChatTurn[] = []): boolean {
  const intent = parsePaintQuery(question, history);
  if (intent.wantsPrimer) return false;
  return intent.wantsFinishPaint;
}

function shadeMatches(shade: ChatShadeHit, colour: PaintColourMatch): boolean {
  const family = shade.family.toLowerCase();
  const name = shade.shadeName.toLowerCase();
  const code = shade.shadeCode.toLowerCase();
  if (colour.key === "ivory") return /ivory/.test(name);
  if (colour.key === "cream") return family === "creams" || /cream/.test(name);
  if (colour.key === "pink") return /pink|blush|rose/.test(name);
  if (colour.key === "purple") return /lavender|purple|violet/.test(name);
  if (colour.key === "black") return /black/.test(name);
  if (colour.key === "offwhite") return /off white|ivory|pearl/.test(name);
  if (colour.families.some((item) => family === item.toLowerCase())) return true;
  if (colour.nameNeedles.some((needle) => name.includes(needle))) return true;
  return code === colour.key;
}

function loadShades(catalog = ""): ChatShadeHit[] {
  const sqlite = getSqlite();
  return sqlite
    .prepare(
      `SELECT shade_code as shadeCode, shade_name as shadeName, family, brand, catalog, hex
       FROM paint_shades
       WHERE enabled = 1 ${catalog ? "AND catalog = ?" : ""}
       ORDER BY popular DESC, family, shade_name`,
    )
    .all(...(catalog ? [catalog] : [])) as ChatShadeHit[];
}

export function matchPaintShades(colour: PaintColourMatch | null, finish: PaintFinishKind, limit = 6): ChatShadeHit[] {
  bootstrap();
  const sqlite = getSqlite();
  let table = false;
  try {
    table = Boolean(sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'paint_shades'").get());
  } catch {
    table = false;
  }
  if (!table) return [];
  const catalog = finish === "enamel" ? "enamel_ready" : finish === "any" ? "" : "asian_paints_tint";
  const pool = loadShades(catalog);
  const source = pool.length ? pool : loadShades();
  const matched = colour ? source.filter((shade) => shadeMatches(shade, colour)) : source;
  const ranked =
    colour && matched.length < 2 ? loadShades().filter((shade) => shadeMatches(shade, colour)) : matched.length ? matched : source;
  const seen = new Set<string>();
  const unique: ChatShadeHit[] = [];
  for (const shade of ranked) {
    const key = `${shade.shadeCode}:${shade.shadeName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(shade);
    if (unique.length >= limit) break;
  }
  return unique;
}

function productFitsFinish(name: string, picker: string, finish: PaintFinishKind): boolean {
  const haystack = name.toLowerCase();
  if (/\bprimer\b|\bputty\b|\bputti\b/.test(haystack)) return false;
  if (finish === "enamel") return picker === "enamel_ready" || /\benamel\b/.test(haystack);
  if (finish === "exterior") return /apex|ace|exterior/.test(haystack);
  if (finish === "interior") return /royale|tractor|premium emulsion|interior|distemper/.test(haystack) && !/apex|exterior/.test(haystack);
  if (finish === "wall") return picker === "asian_paints_tint" && !/\benamel\b/.test(haystack);
  return picker === "asian_paints_tint" || picker === "enamel_ready";
}

function preferenceScore(name: string): number {
  const index = PREFERRED_FINISH.findIndex((pattern) => pattern.test(name));
  let score = index >= 0 ? 100 - index : /colour/i.test(name) ? 40 : 20;
  if (/base white/i.test(name)) score -= 35;
  return score;
}

export function listTintableFinishPaints(citySlug: string, finish: PaintFinishKind, limit = 10): ChatPaintProduct[] {
  bootstrap();
  const sqlite = getSqlite();
  const city = sqlite.prepare("SELECT id FROM cities WHERE slug = ?").get(citySlug) as { id: number } | undefined;
  const fallback = sqlite.prepare("SELECT id FROM cities WHERE enabled = 1 ORDER BY name LIMIT 1").get() as { id: number } | undefined;
  const cityId = city?.id || fallback?.id || 0;
  const rows = sqlite
    .prepare(
      `SELECT p.id, p.slug, p.name as title, p.brand,
              COALESCE(cp.price_paise, v.price_paise) as pricePaise,
              v.compare_paise as comparePaise,
              (SELECT COALESCE(pi.thumb_url, pi.url) FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_cover DESC, pi.sort_order LIMIT 1) as image,
              COALESCE(p.shade_picker, '') as shadePicker,
              COALESCE(p.shade_required, 0) as shadeRequired,
              ${sellableCitySql("v.id", String(cityId))} as qty
       FROM products p
       JOIN variants v ON v.id = (
         SELECT v2.id FROM variants v2 WHERE v2.product_id = p.id AND v2.enabled = 1 ORDER BY v2.price_paise LIMIT 1
       )
       LEFT JOIN city_prices cp ON cp.variant_id = v.id AND cp.city_id = ?
       WHERE p.enabled = 1 AND p.deleted_at IS NULL AND COALESCE(p.shade_picker, '') != ''`,
    )
    .all(cityId) as {
    id: number;
    slug: string;
    title: string;
    brand: string;
    pricePaise: number;
    comparePaise: number | null;
    image: string | null;
    shadePicker: string;
    shadeRequired: number;
    qty: number;
  }[];
  return rows
    .filter((row) => productFitsFinish(row.title, row.shadePicker, finish))
    .sort(
      (a, b) =>
        preferenceScore(b.title) - preferenceScore(a.title) ||
        Number(b.shadeRequired) - Number(a.shadeRequired) ||
        Number(b.qty > 0) - Number(a.qty > 0) ||
        a.title.localeCompare(b.title),
    )
    .slice(0, limit)
    .map((row) => {
      const photos = chatProductImages(row.id, row.image, row.image);
      const qty = Number(row.qty) || 0;
      return {
        id: row.id,
        slug: row.slug,
        title: row.title,
        brand: row.brand,
        pricePaise: row.pricePaise,
        comparePaise: consistentComparePaise(row.pricePaise, row.comparePaise),
        image: photos.image,
        imageUrl: photos.imageUrl,
        inStock: qty > 0,
        qty,
        shadePicker: row.shadePicker,
        shadeRequired: Boolean(row.shadeRequired),
      };
    });
}

export function countTintableFinishPaints(citySlug: string, finish: PaintFinishKind): number {
  return listTintableFinishPaints(citySlug, finish, 500).length;
}

function shortPaintName(title: string): string {
  return title
    .replace(/^Asian Paints\s+/i, "")
    .replace(/\s+[—-]\s+Colour$/i, "")
    .replace(/\s+luxury emulsion paint$/i, "")
    .replace(/\s+\[.*?\]\s*$/g, "")
    .trim();
}

export function paintShadeReply(intent: PaintQueryIntent, shades: ChatShadeHit[], products: ChatPaintProduct[]): string {
  const colourLabel = intent.colour?.label || "your chosen colour";
  const shadeText = shades
    .slice(0, 4)
    .map((shade) => `${shade.shadeName} (${shade.shadeCode})`)
    .join(", ");
  const productText = products.slice(0, 4).map((product) => shortPaintName(product.title)).join(", ");
  const finishHint =
    intent.finish === "enamel" ? "enamel" : intent.finish === "exterior" ? "exterior" : intent.finish === "interior" || intent.finish === "wall" ? "wall" : "finish";
  const lead = intent.followUpPaint ? "Yes, finish paint is available." : `Yes, ${colourLabel} ${finishHint} paint is available as tintable finish paint.`;
  return sanitizeChatReply(
    [
      lead,
      shades.length ? `Shade Card matches: ${shadeText}. Custom shades are also on the Shade Card.` : "Custom shades are available on the Shade Card.",
      productText ? `Tintable paints: ${productText}.` : "Open a tintable finish paint to pick a shade.",
      "Tap a paint and choose your shade from the Shade Card on the product page.",
    ].join(" "),
  );
}

/** Drop stray "." lines that can appear in Shade Card follow-up replies. */
export function sanitizeChatReply(reply: string): string {
  return reply
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && line !== ".")
    .join("\n")
    .replace(/(^|\n)\s*\.\s*(?=\n|$)/g, "$1")
    .replace(/[ \t]+\./g, ".")
    .replace(/\.\s+\./g, ".")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\+91[\s-]?8417900834/g, "")
    .replace(/\b8417900834\b/g, "")
    .replace(/\bcall (the )?(store|support) number\b/gi, "open the order and tap Need help")
    .trim();
}

export function paintContextBlock(intent: PaintQueryIntent, shades: ChatShadeHit[], products: ChatPaintProduct[]): string {
  return [
    "SHADE CARD AND TINTABLE FINISH PAINT CONTEXT. Use only these catalog facts.",
    `Requested colour: ${intent.colour?.label || "unspecified"}. Finish filter: ${intent.finish}.`,
    `Matching paint_shades: ${shades.map((shade) => `${shade.shadeName} ${shade.shadeCode} family=${shade.family} catalog=${shade.catalog} brand=${shade.brand}`).join("; ") || "none named; custom shades still available on the Shade Card"}.`,
    `Tintable finish paints: ${products.map((product) => `${product.title} slug=${product.slug} shadePicker=${product.shadePicker}`).join("; ") || "none"}.`,
    "Never say a colour is unavailable just because that colour word is missing from products.name.",
    "Never say we only have primer in a colour. Primers are not finish paint.",
    "Tell the customer to tap a tintable paint and choose a shade from the Shade Card on the product page.",
  ].join(" ");
}

export function looksLikeFalsePaintDenial(reply: string): boolean {
  return /only have .{0,48}primer|only .{0,24}primer in stock|do not have .{0,40}(finish )?paint|don't have .{0,40}(finish )?paint|dont have .{0,40}paint|no .{0,24}(finish |wall |yellow |blue )?paint|not finish paint|currently only have/i.test(
    reply,
  );
}
