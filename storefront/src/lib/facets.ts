import { facetConfigFor, type FacetDef } from "./facet-config";

export type FacetSource = {
  category: string;
  subcategory: string;
  brand: string;
  model: string;
  size: string;
  unit: string;
  name: string;
  specs: string;
};

const BRAND_ALIASES: Record<string, string> = {
  cera: "Cera",
  "dr fixit": "Dr. Fixit",
  "dr. fixit": "Dr. Fixit",
  "myk laticrete": "MYK Laticrete",
  "asian paints": "Asian Paints",
  "birla white": "Birla White",
};

const COLOURS: [RegExp, string][] = [
  [/\bwhite\b/i, "White"],
  [/\bblack\b/i, "Black"],
  [/\bgr[ae]y\b/i, "Grey"],
  [/\bblue\b/i, "Blue"],
  [/\bred\b/i, "Red"],
  [/\bgreen\b/i, "Green"],
  [/\byellow\b/i, "Yellow"],
  [/\bbrown\b/i, "Brown"],
  [/\bivory\b/i, "Ivory"],
  [/\bbeige\b/i, "Beige"],
  [/\bcream\b/i, "Cream"],
  [/\bsilver\b/i, "Silver"],
  [/\bgold\b/i, "Gold"],
  [/\bchrome\b/i, "Chrome"],
  [/\borange\b/i, "Orange"],
  [/\bpink\b/i, "Pink"],
  [/\bcopper\b/i, "Copper"],
];

export function normalizeBrand(raw: string): string {
  const trimmed = raw.replace(/\s+/g, " ").trim();
  if (!trimmed) return "";
  if (trimmed.length > 40 || /product description|trusted brand|formulation/i.test(trimmed)) return "";
  return BRAND_ALIASES[trimmed.toLowerCase()] || trimmed;
}

export function normalizeSize(raw: string): string {
  let text = raw.replace(/\s+/g, " ").trim();
  if (!text) return "";
  text = text.replace(/\bbag\b/gi, "").replace(/\s+/g, " ").trim();
  text = text.replace(/^0+(\d)/, "$1");
  const pack = text.match(/^(\d+(?:\.\d+)?)\s*(kg|g|ml|l|ltr|litre|liter|mm|cm|m|mtr|meter|metre|pcs|pc|nos|inch|in|ft)\b/i);
  if (pack) return formatUnit(pack[1], pack[2]);
  return text.slice(0, 48);
}

function formatUnit(amount: string, unit: string): string {
  const number = String(Number(amount));
  const key = unit.toLowerCase();
  const label =
    key === "l" || key === "ltr" || key === "litre" || key === "liter"
      ? "L"
      : key === "mtr" || key === "meter" || key === "metre"
        ? "m"
        : key === "pc" || key === "nos"
          ? "pcs"
          : key === "in" || key === "inch"
            ? "in"
            : key;
  return `${number} ${label}`;
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const clean = value.trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    out.push(clean);
  }
  return out;
}

function preferredPacks(row: FacetSource): string[] {
  const fromSize = packsFrom(row.size);
  if (fromSize.length) return fromSize.slice(0, 3);
  const fromName = packsFrom(row.name);
  if (fromName.length) return fromName.slice(0, 2);
  return packsFrom(row.specs).slice(0, 2);
}

function preferredKg(row: FacetSource): string[] {
  const identity = packsFrom(`${row.size} ${row.name}`).filter((value) => value.endsWith("kg"));
  if (identity.length) return identity.slice(0, 2);
  return packsFrom(row.specs).filter((value) => value.endsWith("kg")).slice(0, 2);
}

function packsFrom(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*(kg|g|ml|l|ltr|litre|liter)\b/gi)) {
    found.push(formatUnit(match[1], match[2]));
  }
  return unique(found);
}

function lengthsFrom(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:mtr|mtrs|meters|meter|metres|metre|m)\b/gi)) {
    const unit = match[0];
    if (/mm\b/i.test(unit)) continue;
    found.push(`${Number(match[1])} m`);
  }
  return unique(found);
}

function sqmmFrom(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:sq\.?\s*mm|sqmm)/gi)) {
    found.push(`${Number(match[1])} sq mm`);
  }
  return unique(found);
}

function coloursFrom(text: string): string[] {
  const found: string[] = [];
  const listed = text.match(/colours?\s+available:\s*([^.]+)/i);
  const source = listed ? listed[1] : text;
  for (const [pattern, label] of COLOURS) {
    if (pattern.test(source)) found.push(label);
  }
  return unique(found);
}

function shortModel(model: string): string {
  const text = model.replace(/\s+/g, " ").trim();
  if (!text || text.length > 36) return "";
  if (text.split(" ").length > 5) return "";
  if (/preferred choice|product description|for lifetime/i.test(text)) return "";
  return text;
}

function steelContext(text: string): boolean {
  return /tmt|rebar|thermo[\s-]*mechanically|steel bar|tor steel|\bfe\s?-?\s?\d{3}/i.test(text);
}

function add(bag: Record<string, string[]>, key: string, values: string[]) {
  const clean = unique(values);
  if (clean.length) bag[key] = clean;
}

export function extractFacets(row: FacetSource): Record<string, string[]> {
  const allowed = new Set(facetConfigFor(row.category).filter((facet) => facet.kind === "multi").map((facet) => facet.key));
  const bag: Record<string, string[]> = {};
  const blob = [row.name, row.subcategory, row.model, row.size, row.unit, row.specs].join(" \n ");
  const identity = [row.name, row.size, row.model].join(" ");
  const brand = normalizeBrand(row.brand);
  if (allowed.has("brand") && brand) add(bag, "brand", [brand]);
  if (allowed.has("type") && row.subcategory && !/^uncategorized$/i.test(row.subcategory)) add(bag, "type", [row.subcategory.trim()]);
  if (allowed.has("model")) add(bag, "model", [shortModel(row.model)]);
  if (allowed.has("size")) add(bag, "size", [normalizeSize(row.size)].filter(Boolean));
  if (allowed.has("colour")) add(bag, "colour", coloursFrom(blob));
  if (allowed.has("pack")) add(bag, "pack", preferredPacks(row));
  if (allowed.has("bag_kg")) add(bag, "bag_kg", preferredKg(row));
  if (allowed.has("length_m")) add(bag, "length_m", lengthsFrom(`${row.size} ${row.name}`).slice(0, 3));
  if (allowed.has("sqmm")) add(bag, "sqmm", sqmmFrom(blob).slice(0, 8));
  if (allowed.has("amp")) {
    const amps: string[] = [];
    if (/switch|mcb|socket|rccb|isolator/i.test(`${row.subcategory} ${row.name}`)) {
      for (const match of blob.matchAll(/\b(\d{1,2})\s*A\b/g)) {
        const value = Number(match[1]);
        if (value >= 2 && value <= 63) amps.push(`${value} A`);
      }
    }
    add(bag, "amp", amps.slice(0, 6));
  }
  if (allowed.has("grade") || allowed.has("steel_grade") || allowed.has("paint_type") || allowed.has("finish") || allowed.has("thickness_mm") || allowed.has("diameter_mm")) {
    add(bag, "grade", grades(row, blob));
    add(bag, "steel_grade", steelGrades(blob));
    add(bag, "paint_type", paintTypes(blob));
    add(bag, "finish", finishes(blob));
    add(bag, "thickness_mm", thickness(row));
    if (steelContext(blob)) {
      const diameters: string[] = [];
      for (const match of `${row.size} ${row.name} ${row.model}`.matchAll(/\b(\d+(?:\.\d+)?)\s*mm\b/gi)) {
        diameters.push(`${Number(match[1])} mm`);
      }
      add(bag, "diameter_mm", diameters.slice(0, 4));
    }
  }
  for (const key of Object.keys(bag)) {
    if (!allowed.has(key)) delete bag[key];
  }
  return bag;
}

function grades(row: FacetSource, blob: string): string[] {
  if (row.category === "Plywood & Boards") {
    const found: string[] = [];
    if (/\bBWP\b|boiling water/i.test(blob)) found.push("BWP");
    if (/\bBWR\b/i.test(blob)) found.push("BWR");
    if (/\bMR\b|moisture resistant/i.test(blob)) found.push("MR");
    if (/HDHMR/i.test(blob)) found.push("HDHMR");
    if (/\bMDF\b/i.test(blob)) found.push("MDF");
    return unique(found);
  }
  const found: string[] = [];
  if (/white cement/i.test(blob)) found.push("White");
  if (/\bPPC\b|pozzolana/i.test(blob)) found.push("PPC");
  if (/OPC\s*53|\b53\s*grade/i.test(blob)) found.push("OPC 53");
  if (/OPC\s*43|\b43\s*grade/i.test(blob)) found.push("OPC 43");
  return unique(found);
}

function steelGrades(blob: string): string[] {
  if (!steelContext(blob)) return [];
  const found: string[] = [];
  for (const match of blob.matchAll(/\bFe\s?-?\s?(415|500D|550D|500|550|600)\b/gi)) {
    const token = match[1].toUpperCase();
    found.push(token.endsWith("D") ? `Fe${token}` : `Fe${token}`);
  }
  return unique(found);
}

function paintTypes(blob: string): string[] {
  const found: string[] = [];
  if (/emulsion/i.test(blob)) found.push("Emulsion");
  if (/enamel/i.test(blob)) found.push("Enamel");
  if (/primer/i.test(blob)) found.push("Primer");
  if (/distemper/i.test(blob)) found.push("Distemper");
  if (/putty/i.test(blob)) found.push("Putty");
  if (/polish|polyurethane|wood finish|\bPU\b/i.test(blob)) found.push("Wood finish");
  if (/texture/i.test(blob)) found.push("Texture");
  return unique(found);
}

function finishes(blob: string): string[] {
  const found: string[] = [];
  if (/high[\s-]*gloss/i.test(blob)) found.push("High gloss");
  else if (/\bgloss\b/i.test(blob)) found.push("Gloss");
  if (/\bmatte?\b/i.test(blob)) found.push("Matt");
  if (/\bsatin\b/i.test(blob)) found.push("Satin");
  if (/\bsilk\b/i.test(blob)) found.push("Silk");
  if (/\bsheen\b/i.test(blob)) found.push("Sheen");
  if (/\bsuede\b/i.test(blob)) found.push("Suede");
  return unique(found);
}

function thickness(row: FacetSource): string[] {
  if (row.category !== "Plywood & Boards") return [];
  const found: string[] = [];
  for (const match of `${row.size} ${row.name} ${row.model}`.matchAll(/\b(\d{1,2}(?:\.\d+)?)\s*mm\b/gi)) {
    found.push(`${Number(match[1])} mm`);
  }
  return unique(found).slice(0, 3);
}

export type CoverageFacet = FacetDef & { products: number; values: number };

export function facetCoverage(rows: { category: string; facets: Record<string, string[]> }[]): { category: string; products: number; facets: CoverageFacet[] }[] {
  const names = [...new Set(rows.map((row) => row.category))];
  return names.map((category) => {
    const group = rows.filter((row) => row.category === category);
    const facets = facetConfigFor(category).map((def) => {
      if (def.kind !== "multi") return { ...def, products: group.length, values: 0 };
      const values = new Set<string>();
      let products = 0;
      for (const row of group) {
        const list = row.facets[def.key] || [];
        if (list.length) products += 1;
        for (const value of list) values.add(value);
      }
      return { ...def, products, values: values.size };
    });
    return { category, products: group.length, facets };
  });
}
