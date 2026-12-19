import { getSqlite } from "../db";
import { uniqueSlug } from "../slug";

export type AutoGroupProduct = {
  id: number;
  name: string;
  brand: string;
  sku: string;
};

export type ParsedAxes = {
  baseName: string;
  brandKey: string;
  axes: Record<string, string>;
};

export type ExistingGroupMember = {
  productId: number;
  groupId: number;
  groupName: string;
  brand: string;
  options?: Record<string, string> | string;
  groupAxes?: string[] | string;
};

export type AutoGroupPlanItem = {
  key: string;
  name: string;
  brand: string;
  axes: string[];
  members: { productId: number; name: string; options: Record<string, string> }[];
  existingGroupId: number | null;
  action: "create" | "extend" | "skip";
};

export type AutoGroupResult = {
  dryRun: boolean;
  groupsCreated: number;
  groupsUpdated: number;
  productsGrouped: number;
  skippedExisting: number;
  plans: AutoGroupPlanItem[];
};

const PACK = /\b(\d+(?:\.\d+)?)\s*(ml|l|ltr|litre|litres|kg|g|gm)\b(?:\s*bag)?/gi;
const PACK_OF = /\bpack\s+of\s+(\d+)\b|\b(\d+)\s*(?:pcs|pc|pieces)\b/gi;
const FRACTIONAL_INCH =
  /\b(?:\d+\s*(?:[*\-x×]|\s)\s*)?\d+\s*\/\s*\d+\s*(?:"|”|inches\b|inch\b|in\b)/gi;
const SIZE = /(?<!\/)\b(\d+(?:\.\d+)?)\s*(mm|cm|inch|in)\b|(?<!\/)\b(\d+(?:\.\d+)?)\s*["”]/gi;
const DIM = /\b(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\b/gi;
const WATT = /\b(\d+(?:\.\d+)?)\s*w\b/gi;
const BASE = /\b(base white|colour|color|warm white|cool white|daylight|natural white)\b/gi;
const FINISH = /\b(glossy|satin|matt|matte|sealer|chrome|antique|stainless steel|\bss\b)\b/gi;
const FINISH_COLOR = /\b(black|white)\b/gi;
const TITLE_SPEC = /\b(\d+(?:\.\d+)?)\s*(mm|cm|inch|in|ft|kg|g|ml|l|ltr|w)\b/gi;

function cleanName(name: string): string {
  return name
    .replace(/\[[^\]]*]/g, " ")
    .replace(/[—–]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleCase(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function take(regex: RegExp, text: string): { value: string; rest: string }[] {
  const hits: { value: string; rest: string }[] = [];
  const copy = new RegExp(regex.source, regex.flags);
  let match: RegExpExecArray | null;
  while ((match = copy.exec(text))) {
    hits.push({ value: match[0], rest: "" });
  }
  return hits;
}

function strip(text: string, regex: RegExp): string {
  return text.replace(new RegExp(regex.source, regex.flags), " ").replace(/\s+/g, " ").trim();
}

function normalizeToken(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function normalizeOptionValue(value: string): string {
  return value
    .toLowerCase()
    .replace(/["”]/g, "")
    .replace(/×/g, "x")
    .replace(/\s+/g, "")
    .replace(/inches|inch/g, "in");
}

function prettyFractionalInch(raw: string): string {
  const match = raw.match(/^(?:(\d+)\s*(?:[*\-x×]|\s)\s*)?(\d+)\s*\/\s*(\d+)/);
  if (!match) return normalizeToken(raw.replace(/["”]/g, " inch"));
  const fraction = `${match[2]}/${match[3]}`;
  return match[1] ? `${match[1]}-${fraction} inch` : `${fraction} inch`;
}

function prettyAxis(kind: string, raw: string): string {
  const value = normalizeToken(raw);
  if (kind === "pack") {
    const packOf = value.match(/^pack\s+of\s+(\d+)$/i) || value.match(/^(\d+)\s*(?:pcs|pc|pieces)$/i);
    if (packOf) return `Pack of ${packOf[1]}`;
    return value
      .replace(/\b(ltr|litre|litres)\b/gi, "L")
      .replace(/\bml\b/gi, "ml")
      .replace(/\bkg\b/gi, "kg")
      .replace(/\bl\b/gi, "L")
      .replace(/\s*bag$/i, "")
      .replace(/(\d)\s+([a-zA-Z]+)/, "$1 $2");
  }
  if (kind === "wattage") return value.replace(/\s+/g, "").toUpperCase().replace("W", "W");
  if (kind === "base") {
    const lower = value.toLowerCase();
    if (lower === "color") return "Colour";
    return lower.replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  if (kind === "finish") {
    const lower = value.toLowerCase();
    if (lower === "matte") return "Matt";
    if (lower === "ss" || lower === "stainless steel") return "SS";
    return lower.replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return value.replace(/\s+/g, " ").replace(/["”]/g, " inch");
}

function axisKeys(axes: Record<string, string>): string[] {
  return Object.keys(axes)
    .filter((key) => Boolean(axes[key]?.trim()))
    .sort();
}

function axisSignature(axes: Record<string, string>): string {
  return axisKeys(axes).join(",");
}

function optionSignature(axes: Record<string, string>, keys = axisKeys(axes)): string {
  return keys.map((key) => normalizeOptionValue(axes[key] || "")).join("|");
}

function optionFormat(value: string): string {
  const text = value.toLowerCase();
  if (/\d+\s*[x×]\s*\d+/.test(text)) return "sheet";
  if (/\d+\s*\/\s*\d+/.test(text) || /(?:inch|in|")/.test(text)) return "inch";
  if (/\d+(?:\.\d+)?\s*mm\b/.test(text)) return "mm";
  if (/\d+(?:\.\d+)?\s*cm\b/.test(text)) return "cm";
  if (/\d+(?:\.\d+)?\s*w\b/.test(text)) return "wattage";
  if (/pack of|\d+\s*(?:kg|g|gm|ml|l|ltr|litre)/.test(text)) return "pack";
  return "other";
}

function parseOptions(raw: Record<string, string> | string | undefined): Record<string, string> {
  if (!raw) return {};
  if (typeof raw !== "string") return raw;
  try {
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function parseAxesList(raw: string[] | string | undefined): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function titleSpecs(text: string): string[] {
  return take(TITLE_SPEC, text).map((hit) => normalizeOptionValue(hit.value));
}

function candidateSpecs(productName: string, axes: Record<string, string>): string[] {
  return [...titleSpecs(productName), ...Object.values(axes).flatMap((value) => titleSpecs(value))];
}

function hasCleanOption(axes: Record<string, string>): boolean {
  const keys = axisKeys(axes);
  if (!keys.length) return false;
  return keys.every((key) => {
    const value = axes[key]?.trim() || "";
    return Boolean(value) && !value.endsWith("/") && /[a-z0-9]/i.test(value);
  });
}

export function parseProductAxes(product: { name: string; brand: string }): ParsedAxes {
  let rest = cleanName(product.name);
  const brand = (product.brand || "").trim();
  if (brand && rest.toLowerCase().startsWith(brand.toLowerCase())) {
    rest = rest.slice(brand.length).trim();
  }
  const axes: Record<string, string> = {};
  const packHits = take(PACK, rest);
  if (packHits[0]) axes.pack = prettyAxis("pack", packHits[0].value);
  rest = strip(rest, PACK);
  const packOfHits = take(PACK_OF, rest);
  if (!axes.pack && packOfHits[0]) axes.pack = prettyAxis("pack", packOfHits[0].value);
  rest = strip(rest, PACK_OF);
  const fracHits = take(FRACTIONAL_INCH, rest);
  if (fracHits[0]) axes.size = prettyFractionalInch(fracHits[0].value);
  rest = strip(rest, FRACTIONAL_INCH);
  const dimHits = take(DIM, rest);
  if (!axes.size && dimHits[0]) axes.size = normalizeToken(dimHits[0].value.replace("×", "x"));
  rest = strip(rest, DIM);
  const sizeHits = take(SIZE, rest);
  if (!axes.size && sizeHits[0]) axes.size = prettyAxis("size", sizeHits[0].value);
  rest = strip(rest, SIZE);
  const wattHits = take(WATT, rest);
  if (wattHits[0]) axes.wattage = prettyAxis("wattage", wattHits[0].value);
  rest = strip(rest, WATT);
  const baseHits = take(BASE, rest);
  if (baseHits[0]) axes.base = prettyAxis("base", baseHits[0].value);
  rest = strip(rest, BASE);
  const finishHits = take(FINISH, rest);
  if (finishHits[0]) axes.finish = prettyAxis("finish", finishHits[0].value);
  rest = strip(rest, FINISH);
  if (!axes.base) {
    const colorHits = take(FINISH_COLOR, rest);
    if (colorHits[0] && /\b(enamel|primer|paint|emulsion|putty|distemper)\b/i.test(product.name) === false) {
      axes.finish = prettyAxis("finish", colorHits[0].value);
      rest = strip(rest, FINISH_COLOR);
    }
  }
  rest = rest.replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
  const baseName = titleCase(rest.replace(/^[\s\-–—|:]+|[\s\-–—|:]+$/g, ""));
  return { baseName, brandKey: brand.toLowerCase(), axes };
}

function groupKey(parsed: ParsedAxes): string {
  return `${parsed.brandKey}::${parsed.baseName.toLowerCase()}`;
}

function differingAxes(members: { axes: Record<string, string> }[]): string[] {
  const keys = new Set<string>();
  for (const member of members) for (const key of axisKeys(member.axes)) keys.add(key);
  return [...keys].filter((key) => new Set(members.map((member) => member.axes[key] || "")).size > 1).sort();
}

function uniqueByOption<T extends { axes: Record<string, string> }>(members: T[], keys: string[]): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const member of members) {
    const signature = optionSignature(member.axes, keys);
    if (!signature || seen.has(signature)) continue;
    seen.add(signature);
    unique.push(member);
  }
  return unique;
}

function sameAxisType(members: { axes: Record<string, string> }[]): boolean {
  if (members.length < 2) return false;
  const signature = axisSignature(members[0].axes);
  if (!signature) return false;
  return members.every((member) => axisSignature(member.axes) === signature && hasCleanOption(member.axes));
}

function existingOptionValues(members: ExistingGroupMember[]): Set<string> {
  const values = new Set<string>();
  for (const member of members) {
    const options = parseOptions(member.options);
    for (const value of Object.values(options)) {
      const normalized = normalizeOptionValue(value);
      if (normalized) values.add(normalized);
    }
  }
  return values;
}

function existingFormats(members: ExistingGroupMember[]): Set<string> {
  const formats = new Set<string>();
  for (const member of members) {
    for (const value of Object.values(parseOptions(member.options))) {
      if (value.trim()) formats.add(optionFormat(value));
    }
  }
  return formats;
}

function existingAxisKeys(members: ExistingGroupMember[]): string[] {
  const fromGroup = parseAxesList(members[0]?.groupAxes).map((key) => key.toLowerCase());
  if (fromGroup.length) return [...new Set(fromGroup)].sort();
  const keys = new Set<string>();
  for (const member of members) for (const key of axisKeys(parseOptions(member.options))) keys.add(key.toLowerCase());
  return [...keys].sort();
}

function canAppendToGroup(
  groupName: string,
  existingMembers: ExistingGroupMember[],
  candidate: { name: string; axes: Record<string, string> },
): boolean {
  if (!hasCleanOption(candidate.axes)) return false;
  const title = titleSpecs(groupName);
  const candidateDim = candidateSpecs(candidate.name, candidate.axes);
  if (title.length && candidateDim.length && title.some((spec) => !candidateDim.includes(spec))) return false;
  const groupAxes = existingAxisKeys(existingMembers);
  const candidateAxes = axisKeys(candidate.axes);
  if (groupAxes.length && candidateAxes.join(",") !== groupAxes.join(",")) return false;
  const formats = existingFormats(existingMembers);
  const candidateFormats = new Set(Object.values(candidate.axes).map(optionFormat));
  if (formats.size && [...candidateFormats].some((format) => !formats.has(format))) return false;
  const taken = existingOptionValues(existingMembers);
  const candidateValues = Object.values(candidate.axes).map(normalizeOptionValue).filter(Boolean);
  if (!candidateValues.length) return false;
  if (candidateValues.some((value) => taken.has(value))) return false;
  return true;
}

export function planAutoGroups(products: AutoGroupProduct[], existing: ExistingGroupMember[]): AutoGroupPlanItem[] {
  const membership = new Map(existing.map((row) => [row.productId, row]));
  const membersByGroup = new Map<number, ExistingGroupMember[]>();
  for (const row of existing) {
    const list = membersByGroup.get(row.groupId) || [];
    list.push(row);
    membersByGroup.set(row.groupId, list);
  }
  const buckets = new Map<string, { product: AutoGroupProduct; parsed: ParsedAxes }[]>();
  for (const product of products) {
    const parsed = parseProductAxes(product);
    if (!parsed.baseName || parsed.baseName.length < 4) continue;
    if (!hasCleanOption(parsed.axes)) continue;
    const key = groupKey(parsed);
    const list = buckets.get(key) || [];
    list.push({ product, parsed });
    buckets.set(key, list);
  }
  const plans: AutoGroupPlanItem[] = [];
  for (const [key, members] of buckets) {
    if (members.length < 2) continue;
    const groupedIds = new Set(members.map((member) => membership.get(member.product.id)?.groupId).filter((id): id is number => Boolean(id)));
    const ungrouped = members.filter((member) => !membership.has(member.product.id));
    const brand = members[0].product.brand || "";
    const name = members[0].parsed.baseName;
    if (groupedIds.size === 0) {
      if (!sameAxisType(members.map((member) => member.parsed))) continue;
      const axes = differingAxes(members.map((member) => member.parsed));
      if (!axes.length) continue;
      const unique = uniqueByOption(
        members.map((member) => ({ ...member, axes: member.parsed.axes })),
        axes,
      );
      if (unique.length < 2 || !sameAxisType(unique.map((member) => member.parsed))) continue;
      plans.push({
        key,
        name,
        brand,
        axes,
        members: unique.map((member) => ({ productId: member.product.id, name: member.product.name, options: member.parsed.axes })),
        existingGroupId: null,
        action: "create",
      });
      continue;
    }
    if (groupedIds.size === 1 && ungrouped.length) {
      const groupId = [...groupedIds][0];
      const existingMembers = membersByGroup.get(groupId) || [];
      const groupName = existingMembers[0]?.groupName || membership.get(members.find((member) => membership.has(member.product.id))?.product.id || 0)?.groupName || "";
      const accepted: typeof ungrouped = [];
      const reserved = existingOptionValues(existingMembers);
      for (const member of ungrouped) {
        if (!canAppendToGroup(groupName, existingMembers, { name: member.product.name, axes: member.parsed.axes })) continue;
        const values = Object.values(member.parsed.axes).map(normalizeOptionValue).filter(Boolean);
        if (values.some((value) => reserved.has(value))) continue;
        values.forEach((value) => reserved.add(value));
        accepted.push(member);
      }
      if (!accepted.length) {
        plans.push({
          key,
          name,
          brand,
          axes: differingAxes(members.map((member) => member.parsed)),
          members: ungrouped.map((member) => ({ productId: member.product.id, name: member.product.name, options: member.parsed.axes })),
          existingGroupId: groupId,
          action: "skip",
        });
        continue;
      }
      plans.push({
        key,
        name,
        brand,
        axes: differingAxes([...existingMembers.map((row) => ({ axes: parseOptions(row.options) })), ...accepted.map((member) => member.parsed)]),
        members: accepted.map((member) => ({ productId: member.product.id, name: member.product.name, options: member.parsed.axes })),
        existingGroupId: groupId,
        action: "extend",
      });
      continue;
    }
    plans.push({
      key,
      name,
      brand,
      axes: differingAxes(members.map((member) => member.parsed)),
      members: members.map((member) => ({ productId: member.product.id, name: member.product.name, options: member.parsed.axes })),
      existingGroupId: groupedIds.size === 1 ? [...groupedIds][0] : null,
      action: "skip",
    });
  }
  return plans.sort((a, b) => a.name.localeCompare(b.name) || a.brand.localeCompare(b.brand));
}

export function autoGroupProducts(options: { dryRun?: boolean } = {}): AutoGroupResult {
  const sqlite = getSqlite();
  const dryRun = Boolean(options.dryRun);
  const products = sqlite
    .prepare(`SELECT id, name, brand, sku FROM products WHERE enabled = 1 AND deleted_at IS NULL`)
    .all() as AutoGroupProduct[];
  const existing = sqlite
    .prepare(
      `SELECT m.product_id as productId, m.group_id as groupId, g.name as groupName, g.brand as brand,
              g.axes as groupAxes, m.options as options
       FROM product_group_members m JOIN product_groups g ON g.id = m.group_id`,
    )
    .all() as ExistingGroupMember[];
  const plans = planAutoGroups(products, existing);
  const result: AutoGroupResult = {
    dryRun,
    groupsCreated: 0,
    groupsUpdated: 0,
    productsGrouped: 0,
    skippedExisting: plans.filter((plan) => plan.action === "skip").length,
    plans,
  };
  if (dryRun) {
    result.groupsCreated = plans.filter((plan) => plan.action === "create").length;
    result.groupsUpdated = plans.filter((plan) => plan.action === "extend").length;
    result.productsGrouped = plans.filter((plan) => plan.action !== "skip").reduce((sum, plan) => sum + plan.members.length, 0);
    return result;
  }
  const usedSlugs = new Set((sqlite.prepare(`SELECT slug FROM product_groups`).all() as { slug: string }[]).map((row) => row.slug));
  const insertGroup = sqlite.prepare(`INSERT INTO product_groups (slug, name, brand, axes) VALUES (?, ?, ?, ?)`);
  const insertMember = sqlite.prepare(
    `INSERT OR IGNORE INTO product_group_members (group_id, product_id, options, swatch_hex, sort_order) VALUES (?, ?, ?, NULL, ?)`,
  );
  const already = sqlite.prepare(`SELECT group_id as groupId FROM product_group_members WHERE product_id = ?`);
  const tx = sqlite.transaction(() => {
    for (const plan of plans) {
      if (plan.action === "skip") continue;
      let groupId = plan.existingGroupId;
      if (plan.action === "create") {
        const slug = uniqueSlug(`${plan.brand} ${plan.name}`.trim() || plan.name, usedSlugs);
        const inserted = insertGroup.run(slug, plan.name, plan.brand, JSON.stringify(plan.axes));
        groupId = Number(inserted.lastInsertRowid);
        result.groupsCreated += 1;
      } else {
        result.groupsUpdated += 1;
      }
      if (!groupId) continue;
      plan.members.forEach((member, index) => {
        if (already.get(member.productId)) return;
        insertMember.run(groupId, member.productId, JSON.stringify(member.options), index);
        result.productsGrouped += 1;
      });
    }
  });
  tx();
  return result;
}

export function autoGroupSummary(result: AutoGroupResult): string {
  const verb = result.dryRun ? "Would create" : "Created";
  const updated = result.dryRun ? "update" : "updated";
  return `${verb} ${result.groupsCreated} groups, ${updated} ${result.groupsUpdated}, grouped ${result.productsGrouped} products.`;
}
