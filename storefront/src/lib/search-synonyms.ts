/**
 * Indian / Lucknow construction synonym dictionary and query expansion.
 * Groups are bidirectional: any term in a group expands to the rest.
 * Custom admin groups are merged in by search-suggest after the database is open.
 */

export type SearchSynonymGroup = {
  id: string;
  terms: string[];
};

export type SearchTermPlan = {
  text: string;
  boundary: boolean;
  exact: boolean;
};

export type SearchPlan = {
  raw: string;
  cleaned: string;
  tokens: string[];
  exactTerms: string[];
  synonymTerms: string[];
  terms: SearchTermPlan[];
};

/** Hindi / Hinglish question filler that should not drive catalog matching. */
export const SEARCH_FILLER_WORDS = new Set([
  "hai",
  "hain",
  "kya",
  "chahiye",
  "milega",
  "milta",
  "milti",
  "batao",
  "dikhao",
  "rate",
  "price",
  "available",
  "please",
  "pls",
  "do",
  "dena",
  "mujhe",
  "mera",
  "koi",
  "ka",
  "ki",
  "ke",
  "se",
  "me",
  "mein",
  "wala",
  "wali",
  "bhai",
]);

const WEAK_SYNONYMS = new Set([
  "rod",
  "tank",
  "board",
  "box",
  "door",
  "handle",
  "light",
  "wire",
  "pipe",
  "tile",
  "tiles",
  "switch",
  "toilet",
  "closet",
  "seat",
  "mixer",
  "color",
  "colour",
  "flush",
  "joint",
  "bulb",
  "socket",
  "plug",
]);

const BOUNDARY_TERMS = new Set([
  "tmt",
  "rebar",
  "tap",
  "int",
  "ply",
  "fan",
  "sand",
  "wc",
  "ewc",
  "rod",
  "nal",
  "tar",
  "jet",
  "tee",
  "led",
  "cob",
  "mcb",
  "db",
  "opc",
  "ppc",
  "mdf",
  "aac",
  "swr",
  "pvc",
  "box",
]);

export const BUILTIN_SYNONYM_GROUPS: SearchSynonymGroup[] = [
  {
    id: "wc",
    terms: [
      "commode",
      "kamod",
      "english seat",
      "western toilet",
      "western seat",
      "toilet seat",
      "toilet",
      "wc",
      "ewc",
      "water closet",
      "toilet bowl",
      "one piece closet",
      "wall hung wc",
      "wall hung closet",
      "floor mounted closet",
      "closet",
    ],
  },
  {
    id: "indian-seat",
    terms: [
      "indian seat",
      "desi seat",
      "indian toilet",
      "latrine seat",
      "orissa pan",
      "orrisa pan",
      "squatting pan",
      "squatting toilet",
    ],
  },
  {
    id: "tmt",
    terms: ["sariya", "saria", "sariye", "loha", "rod", "rebar", "steel rod", "tmt", "steel bar", "fe500", "fe550", "fe500d"],
  },
  {
    id: "tap",
    terms: [
      "nal",
      "toti",
      "tonti",
      "tap",
      "shawa",
      "fuhara",
      "jet",
      "hand shower",
      "bib cock",
      "pillar cock",
      "angle valve",
      "angle cock",
      "faucet",
      "mixer",
      "shower",
      "health faucet",
      "jet spray",
      "basin mixer",
      "wall mixer",
    ],
  },
  {
    id: "wire",
    terms: ["taar", "bijli taar", "bijli wire", "wire", "tar", "cable", "frls", "coil", "house wire", "copper wire"],
  },
  { id: "hinge", terms: ["kabja", "kabza", "hinge"] },
  { id: "bolt", terms: ["kundi", "chitkani", "tower bolt", "aldrop"] },
  { id: "lock", terms: ["tala", "lock", "mortise"] },
  { id: "handle", terms: ["handle", "door handle"] },
  { id: "door", terms: ["darwaza", "door", "door closer"] },
  { id: "drawer", terms: ["drawer slide", "channel"] },
  {
    id: "ply",
    terms: ["ply", "patra", "sunmica", "mica", "lakdi", "plywood", "hdhmr", "mdf", "blockboard", "board", "laminate", "flush door"],
  },
  {
    id: "paint",
    terms: [
      "rang",
      "balti",
      "rang balti",
      "putti",
      "patti",
      "chuna",
      "wall paint",
      "color",
      "colour",
      "paint",
      "emulsion",
      "enamel",
      "distemper",
      "putty",
      "wall putty",
      "primer",
    ],
  },
  {
    id: "basin",
    terms: [
      "sink",
      "basin",
      "wash basin",
      "haath dhone wala",
      "kitchen sink",
      "vessel",
      "table top basin",
      "pedestal basin",
    ],
  },
  { id: "sand", terms: ["balu", "baalu", "ret", "sand", "river sand", "m-sand"] },
  { id: "moram", terms: ["moram", "mauranga", "morrum"] },
  { id: "stone", terms: ["gitti", "gitty", "bajri", "aggregate", "stone", "stone chips"] },
  { id: "brick", terms: ["eent", "eet", "int", "brick", "aac block", "red brick"] },
  {
    id: "cistern",
    terms: ["flush", "tank", "cistern", "flush tank", "flushing", "concealed cistern"],
  },
  {
    id: "pipe",
    terms: ["pipe", "paip", "nalli", "elbow", "tee", "joint", "cpvc", "upvc", "swr", "pvc", "bend", "socket", "coupler"],
  },
  {
    id: "light",
    terms: [
      "light",
      "bulb",
      "batti",
      "tubelight",
      "tube light",
      "jhumar",
      "led",
      "cob",
      "panel light",
      "batten",
      "downlight",
      "strip light",
      "spot light",
    ],
  },
  {
    id: "switch",
    terms: [
      "switch",
      "switch board",
      "socket",
      "plug",
      "mcb",
      "box",
      "modular",
      "modular switch",
      "cover plate",
      "db",
      "distribution board",
      "concealed box",
    ],
  },
  {
    id: "modular-kitchen",
    terms: [
      "modular kitchen",
      "kitchen hardware",
      "kitchen accessories",
      "kitchen accessory",
      "tandem box",
      "ss kitchen basket",
      "kitchen basket",
      "magic corner",
      "bottle pullout",
      "bottle pull out",
      "pantry",
      "larder",
      "dish drainer",
      "wicker basket",
      "cabinet lift-up",
      "cabinet lift up",
      "pro lift cabinet",
      "soft close hinge",
      "soft-close hinge",
      "telescopic drawer channel",
      "telescopic channel",
      "gola profile",
      "gola",
      "pullout waste bin",
      "pull out waste bin",
      "waste bin",
      "pvc skirting",
      "quartz kitchen sink",
      "kitchen chimney",
      "furniture & cabinet hardware",
      "furniture and cabinet hardware",
      "ebco",
      "hettich",
    ],
  },
  {
    id: "modular-wardrobe",
    terms: [
      "modular wardrobe",
      "wardrobe hardware",
      "wardrobe accessories",
      "wardrobe rail",
      "wardrobe rails and brackets",
      "furniture & cabinet hardware",
      "furniture and cabinet hardware",
      "ebco",
      "hettich",
    ],
  },
  {
    id: "cement",
    terms: ["cement", "siment", "borea", "bori", "ppc", "opc", "white cement"],
  },
  {
    id: "tile",
    terms: ["tile", "tiles", "farsh", "granite", "marble", "vitrified", "ceramic", "tile adhesive", "grout"],
  },
  { id: "door-frame", terms: ["chaukhat", "door frame", "frame"] },
  { id: "grill", terms: ["jangla", "grill"] },
  { id: "waterproof", terms: ["waterproofing", "waterproof"] },
  { id: "geyser", terms: ["geyser", "water heater"] },
  { id: "fan", terms: ["fan", "pankha"] },
];

export function normalizeSearchText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[%_]/g, "")
    .replace(/[^a-z0-9+\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function stripFillerWords(raw: string): string {
  const tokens = normalizeSearchText(raw)
    .split(" ")
    .filter((token) => token && !SEARCH_FILLER_WORDS.has(token));
  return tokens.join(" ");
}

export function needsBoundary(term: string): boolean {
  const text = term.trim().toLowerCase();
  if (!text) return false;
  if (text.includes(" ")) return text.split(" ").some((part) => needsBoundary(part));
  return text.length <= 3 || BOUNDARY_TERMS.has(text);
}

/** Whole-word tokens such as tap/tmt/wc stay strict; other tokens may prefix-match while typing. */
export function allowsPrefixMatch(term: string): boolean {
  const text = term.trim().toLowerCase();
  if (!text || text.length < 2) return false;
  if (text.includes(" ")) return text.split(" ").every((part) => allowsPrefixMatch(part) || part.length >= 2);
  return !BOUNDARY_TERMS.has(text);
}

function isWordChar(char: string): boolean {
  return char >= "a" && char <= "z" || char >= "0" && char <= "9";
}

export function termHits(haystack: string, term: string, boundary = needsBoundary(term)): boolean {
  const text = haystack.toLowerCase();
  const needle = term.toLowerCase().trim();
  if (!needle) return false;
  if (!boundary) return text.includes(needle);
  let from = 0;
  while (from <= text.length - needle.length) {
    const index = text.indexOf(needle, from);
    if (index < 0) return false;
    const before = index === 0 ? "" : text[index - 1];
    const after = text[index + needle.length] || "";
    if ((!before || !isWordChar(before)) && (!after || !isWordChar(after))) return true;
    from = index + 1;
  }
  return false;
}

/** True when a haystack word starts with the typed token, so "te" matches "Tesa". */
export function wordPrefixHits(haystack: string, term: string): boolean {
  const text = haystack.toLowerCase();
  const needle = term.toLowerCase().trim();
  if (!needle) return false;
  let from = 0;
  while (from <= text.length - needle.length) {
    const index = text.indexOf(needle, from);
    if (index < 0) return false;
    const before = index === 0 ? "" : text[index - 1];
    if (!before || !isWordChar(before)) return true;
    from = index + 1;
  }
  return false;
}

export function prefixLikePatterns(term: string): string[] {
  return [`${term}%`, `% ${term}%`, `%-${term}%`, `%/${term}%`];
}

export function searchTokens(haystack: string): string[] {
  return haystack.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function sqlBoundaryHits(haystack: string, term: string): boolean {
  if (haystack === term) return true;
  if (haystack.startsWith(`${term} `) || haystack.startsWith(`${term}-`) || haystack.startsWith(`${term},`) || haystack.startsWith(`${term}/`)) return true;
  if (haystack.endsWith(` ${term}`)) return true;
  return (
    haystack.includes(` ${term} `) ||
    haystack.includes(` ${term},`) ||
    haystack.includes(` ${term}-`) ||
    haystack.includes(` ${term}/`) ||
    haystack.includes(` ${term}.`)
  );
}

function sqlPrefixHits(haystack: string, term: string): boolean {
  if (haystack.startsWith(term)) return true;
  return haystack.includes(` ${term}`) || haystack.includes(`-${term}`) || haystack.includes(`/${term}`);
}

/** Coarse candidate filter matching the old SQL LIKE search, including SKU hyphen quirks. */
export function productCoarseHits(haystack: string, plan: SearchPlan): boolean {
  if (!plan.terms.length) return false;
  const hay = haystack.toLowerCase();
  return plan.terms.some((term) => {
    if (term.boundary ? sqlBoundaryHits(hay, term.text) : hay.includes(term.text)) return true;
    return allowsPrefixMatch(term.text) && sqlPrefixHits(hay, term.text);
  });
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const text = value.trim().toLowerCase();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

function groupTerms(group: SearchSynonymGroup): string[] {
  return unique(group.terms);
}

function tokenEquals(token: string, term: string): boolean {
  return token === term;
}

function prefixMatch(query: string, term: string): boolean {
  if (query.length < 3 || term.length < 3) return false;
  if (term.includes(" ")) return query.startsWith(term) || (query.includes(" ") && term.startsWith(query));
  return term.startsWith(query) || (query.startsWith(term) && query.length - term.length <= 2);
}

function phraseIndex(tokens: string[], phrase: string[]): number {
  if (!phrase.length || phrase.length > tokens.length) return -1;
  for (let i = 0; i <= tokens.length - phrase.length; i += 1) {
    if (phrase.every((part, offset) => tokens[i + offset] === part)) return i;
  }
  return -1;
}

export function matchSynonymGroups(cleaned: string, groups: SearchSynonymGroup[]): SearchSynonymGroup[] {
  return matchSynonymPlan(cleaned, groups).groups;
}

const FURNITURE_MODULAR_CONTEXT = /\b(kitchen|wardrobe|furniture)\b/;

/** Bare "modular" means electrical switches unless the query is about kitchen, wardrobe, or furniture. */
function skipElectricalModular(group: SearchSynonymGroup, token: string, cleaned: string): boolean {
  return group.id === "switch" && token === "modular" && FURNITURE_MODULAR_CONTEXT.test(cleaned);
}

function matchSynonymPlan(cleaned: string, groups: SearchSynonymGroup[]): { groups: SearchSynonymGroup[]; consumed: Set<number> } {
  if (!cleaned) return { groups: [], consumed: new Set() };
  const tokens = cleaned.split(" ").filter(Boolean);
  const consumed = new Set<number>();
  const matched = new Map<string, SearchSynonymGroup>();

  const phrases = groups
    .flatMap((group) => groupTerms(group).filter((term) => term.includes(" ")).map((term) => ({ group, term, parts: term.split(" ") })))
    .sort((a, b) => b.parts.length - a.parts.length || b.term.length - a.term.length);

  for (const phrase of phrases) {
    const index = phraseIndex(tokens, phrase.parts);
    if (index < 0) continue;
    if (phrase.parts.some((_, offset) => consumed.has(index + offset))) continue;
    phrase.parts.forEach((_, offset) => consumed.add(index + offset));
    matched.set(phrase.group.id, phrase.group);
  }

  if (cleaned.includes(" ")) {
    for (const group of groups) {
      if (groupTerms(group).some((term) => term === cleaned)) matched.set(group.id, group);
    }
  }

  tokens.forEach((token, index) => {
    if (consumed.has(index)) return;
    for (const group of groups) {
      const terms = groupTerms(group).filter((term) => !term.includes(" "));
      if (skipElectricalModular(group, token, cleaned)) continue;
      if (terms.some((term) => tokenEquals(token, term) || prefixMatch(token, term))) {
        matched.set(group.id, group);
      }
    }
  });

  if (!tokens.length) return { groups: [], consumed };
  if (!matched.size && cleaned.length >= 3) {
    for (const group of groups) {
      if (skipElectricalModular(group, cleaned.split(" ")[0] || "", cleaned)) continue;
      if (groupTerms(group).some((term) => prefixMatch(cleaned, term))) matched.set(group.id, group);
    }
  }
  return { groups: [...matched.values()], consumed };
}

export function planSearchQuery(raw: string, extraGroups: SearchSynonymGroup[] = []): SearchPlan {
  return planSearchQueryFromGroups(raw, [...BUILTIN_SYNONYM_GROUPS, ...extraGroups]);
}

export function planSearchQueryFromGroups(raw: string, groups: SearchSynonymGroup[]): SearchPlan {
  const normalized = normalizeSearchText(raw);
  const cleaned = stripFillerWords(normalized) || normalized;
  const tokens = cleaned.split(" ").filter(Boolean);
  const matchedPlan = matchSynonymPlan(cleaned, groups);
  const matched = matchedPlan.groups;
  const looseTokens = tokens.filter((token, index) => !matchedPlan.consumed.has(index) && (token.length >= 2 || token === "wc"));
  const exactTerms = unique([cleaned, ...looseTokens]);
  const synonymTerms = unique(matched.flatMap((group) => groupTerms(group))).filter((term) => !exactTerms.includes(term));
  const ordered = unique([...exactTerms, ...synonymTerms]).slice(0, 64);
  return {
    raw: raw.trim(),
    cleaned,
    tokens,
    exactTerms,
    synonymTerms,
    terms: ordered.map((text) => ({
      text,
      boundary: needsBoundary(text),
      exact: exactTerms.includes(text),
    })),
  };
}

export function expandSearchTerms(raw: string, extraGroups: SearchSynonymGroup[] = []): string[] {
  return planSearchQuery(raw, extraGroups).terms.map((term) => term.text);
}

function tokenHits(haystack: string, token: string, prefix: boolean): boolean {
  if (termHits(haystack, token, needsBoundary(token))) return true;
  return prefix && allowsPrefixMatch(token) && wordPrefixHits(haystack, token);
}

function tokensMatch(haystack: string, plan: SearchPlan, prefixLast: boolean): boolean {
  const tokens = plan.tokens.filter((token) => token.length >= 2 || token === "wc");
  if (!tokens.length) return false;
  return tokens.every((token, index) => tokenHits(haystack, token, prefixLast && index === tokens.length - 1));
}

function categoryTermHits(haystack: string, term: string): boolean {
  if (termHits(haystack, term, needsBoundary(term))) return true;
  if (BOUNDARY_TERMS.has(term)) {
    return termHits(haystack, `${term}s`, true);
  }
  return wordPrefixHits(haystack, term);
}

/**
 * Category cards require the full query or every token to hit the category
 * name/slug. A single short token such as "te" must not surface "Tees" when
 * the shopper typed "Action te". Single-token Hinglish queries still expand.
 */
export function categoryMatchesPlan(haystack: string, plan: SearchPlan): boolean {
  if (!plan.cleaned && !plan.tokens.length) return false;
  if (plan.cleaned && categoryTermHits(haystack, plan.cleaned)) return true;
  const tokens = plan.tokens.filter((token) => token.length >= 2 || token === "wc");
  if (tokens.length && tokens.every((token) => categoryTermHits(haystack, token))) return true;
  if (tokens.length === 1) {
    const strong = plan.synonymTerms.filter((term) => !WEAK_SYNONYMS.has(term));
    if (strong.some((term) => categoryTermHits(haystack, term))) return true;
  }
  return false;
}

export function productMatchesPlan(haystack: string, plan: SearchPlan): boolean {
  if (!plan.terms.length) return false;
  if (plan.cleaned && termHits(haystack, plan.cleaned, needsBoundary(plan.cleaned))) return true;
  if (plan.cleaned && allowsPrefixMatch(plan.cleaned) && wordPrefixHits(haystack, plan.cleaned)) return true;
  if (tokensMatch(haystack, plan, true)) return true;
  if (!plan.tokens.length && plan.exactTerms.some((term) => termHits(haystack, term, needsBoundary(term)))) return true;
  const strong = plan.synonymTerms.filter((term) => !WEAK_SYNONYMS.has(term));
  if (strong.some((term) => termHits(haystack, term, needsBoundary(term)))) return true;
  if (plan.tokens.some((token) => WEAK_SYNONYMS.has(token))) {
    return plan.synonymTerms.some((term) => termHits(haystack, term, needsBoundary(term)));
  }
  return false;
}

function synonymPrefixBoost(plan: SearchPlan): boolean {
  return plan.tokens.some((token) => token.length >= 3 && plan.synonymTerms.some((term) => term !== token && (term.startsWith(token) || term.split(" ").some((part) => part.startsWith(token)))));
}

export function rankSearchHit(haystack: string, plan: SearchPlan): number {
  if (!plan.terms.length) return 0;
  let score = 0;
  const hay = haystack.toLowerCase();
  if (plan.cleaned && termHits(hay, plan.cleaned, needsBoundary(plan.cleaned))) {
    score += 140;
    if (hay.startsWith(plan.cleaned) || hay.includes(` ${plan.cleaned}`)) score += 20;
  } else if (plan.cleaned && allowsPrefixMatch(plan.cleaned) && wordPrefixHits(hay, plan.cleaned)) {
    score += 120;
  }
  for (const term of plan.exactTerms) {
    if (term === plan.cleaned) continue;
    if (termHits(hay, term, needsBoundary(term))) score += term.includes(" ") ? 90 : 40;
    else if (allowsPrefixMatch(term) && wordPrefixHits(hay, term)) score += term.includes(" ") ? 70 : 36;
  }
  const last = plan.tokens[plan.tokens.length - 1];
  if (last && allowsPrefixMatch(last) && wordPrefixHits(hay, last)) score += 48;
  if (tokensMatch(hay, plan, true)) score += 30;
  const prefixSynonym = synonymPrefixBoost(plan);
  for (const term of plan.synonymTerms) {
    if (termHits(hay, term, needsBoundary(term))) {
      const weak = WEAK_SYNONYMS.has(term);
      score += term.includes(" ") ? (weak ? 6 : 14) : weak ? 3 : 8;
      if (prefixSynonym && !weak) score += 160;
    }
  }
  return score;
}

export function catalogSearchPrompt(): string {
  return [
    "You are the Conmart Lucknow store assistant.",
    "Customers often ask in Hindi, Hinglish, or local trade language.",
    "Before you say an item is unavailable, translate the request into standard English catalog terms and search again.",
    "Examples: commode / kamod / english seat / western toilet -> WC, EWC, water closet, toilet bowl, closet.",
    "indian seat / desi seat / latrine seat -> Orissa pan, squatting pan.",
    "toti / nal / tap -> bib cock, pillar cock, faucet, mixer, health faucet.",
    "kabja / kabza -> hinge. sariya / saria / loha -> TMT bar, steel bar, rebar.",
    "bijli taar / taar -> house wire, copper wire, cable. rang / balti -> paint, emulsion.",
    "batti -> LED, bulb, light. switch board -> modular switch, socket, cover plate.",
    "modular kitchen / kitchen hardware / kitchen accessories -> tandem box, kitchen basket, magic corner, bottle pullout, pantry, larder, dish drainer, wicker basket, cabinet lift-up, soft close hinge, telescopic drawer channel, gola profile, pullout waste bin, pvc skirting, quartz kitchen sink, kitchen chimney, Ebco, Hettich. Bare modular / modular switch still means electrical switches, sockets, and cover plates.",
    "modular wardrobe -> wardrobe rails, Ebco, Hettich, furniture and cabinet hardware.",
    "Project questions for a modular kitchen, wardrobe or almirah, bathroom, room painting without a specific shade, tiling, waterproofing, or house wiring should stay a numbered stage-by-stage checklist in the customer's language (English, Hindi, or Hinglish) and mention only categories the live catalog carries.",
    "Ignore question filler such as hai, kya, chahiye, milega, rate, price, available.",
    "Only say a product is unavailable after the synonym-expanded catalog search returns no matches.",
    "Paint colours are Shade Card shades, not product-name matches. Query paint_shades by family, shade_name, shade_code, brand, and catalog, and offer tintable finish paints whose shade_picker is set (Royale, Tractor Emulsion, Apex, Apcolite Enamel).",
    "yellow / peela -> Yellows. blue / neela -> Blues. green / hara -> Greens. red / laal -> Reds. grey / gray -> Greys. ivory / cream / off-white -> Whites and Creams. pink / gulabi, orange, brown, purple also match Shade Card families or shade names.",
    "Never say we do not have finish paint in a colour just because that colour word is missing from products.name.",
    "Do not return metal, wood, or wall primers when the customer asks for finish, wall, interior, exterior, or enamel paint. Show primers only when they explicitly ask for primer.",
    "Mention matching Shade Card shade names and codes, or say custom shades are available on the Shade Card, and tell the customer to tap a tintable paint and choose a shade from the Shade Card on the product page.",
  ].join(" ");
}
