export type FacetKind = "multi" | "range" | "stock";

export type FacetDef = {
  key: string;
  label: string;
  kind: FacetKind;
};

const COMMON: FacetDef[] = [
  { key: "brand", label: "Brand", kind: "multi" },
  { key: "price", label: "Price", kind: "range" },
  { key: "in_stock", label: "Availability", kind: "stock" },
];

const SPECIFIC: Record<string, FacetDef[]> = {
  "Cement & Binders": [
    { key: "grade", label: "Grade", kind: "multi" },
    { key: "bag_kg", label: "Bag size", kind: "multi" },
    { key: "type", label: "Type", kind: "multi" },
  ],
  "General Construction Materials": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "diameter_mm", label: "Diameter", kind: "multi" },
    { key: "steel_grade", label: "Steel grade", kind: "multi" },
    { key: "size", label: "Size", kind: "multi" },
    { key: "colour", label: "Colour", kind: "multi" },
  ],
  "Tiling & Adhesives": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "size", label: "Size", kind: "multi" },
    { key: "finish", label: "Finish", kind: "multi" },
    { key: "pack", label: "Pack size", kind: "multi" },
  ],
  "Paints & Finishes": [
    { key: "paint_type", label: "Type", kind: "multi" },
    { key: "finish", label: "Finish", kind: "multi" },
    { key: "pack", label: "Pack size", kind: "multi" },
    { key: "colour", label: "Colour", kind: "multi" },
  ],
  "Plywood & Boards": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "grade", label: "Grade", kind: "multi" },
    { key: "thickness_mm", label: "Thickness", kind: "multi" },
    { key: "size", label: "Size", kind: "multi" },
  ],
  "Plumbing & Sanitary": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "model", label: "Model", kind: "multi" },
    { key: "size", label: "Size", kind: "multi" },
    { key: "colour", label: "Colour", kind: "multi" },
  ],
  "Electrical & Lighting": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "sqmm", label: "Size (sq mm)", kind: "multi" },
    { key: "length_m", label: "Length", kind: "multi" },
    { key: "colour", label: "Colour", kind: "multi" },
    { key: "amp", label: "Current", kind: "multi" },
  ],
  "CCTV & Networking": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "model", label: "Model", kind: "multi" },
    { key: "size", label: "Size", kind: "multi" },
  ],
  "Hand Tools & Hardware": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "model", label: "Model", kind: "multi" },
    { key: "size", label: "Size", kind: "multi" },
  ],
  "Power Tools": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "model", label: "Model", kind: "multi" },
    { key: "size", label: "Size", kind: "multi" },
  ],
  "Adhesives & Tapes": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "pack", label: "Pack size", kind: "multi" },
  ],
  "Waterproofing & Sealants": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "pack", label: "Pack size", kind: "multi" },
  ],
  "Door & Glass Hardware": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "model", label: "Model", kind: "multi" },
    { key: "size", label: "Size", kind: "multi" },
  ],
  "Furniture & Cabinet Hardware": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "model", label: "Model", kind: "multi" },
    { key: "size", label: "Size", kind: "multi" },
  ],
  "Safety & PPE": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "size", label: "Size", kind: "multi" },
  ],
  "Cleaning & Chemicals": [
    { key: "type", label: "Type", kind: "multi" },
    { key: "pack", label: "Pack size", kind: "multi" },
  ],
  "Services & Charges": [{ key: "type", label: "Type", kind: "multi" }],
  "Customize Your Stuff": [{ key: "type", label: "Type", kind: "multi" }],
};

export const CONSTRUCTION_CATEGORIES = [
  "Cement & Binders",
  "General Construction Materials",
  "Tiling & Adhesives",
  "Paints & Finishes",
  "Plywood & Boards",
  "Plumbing & Sanitary",
  "Electrical & Lighting",
  "CCTV & Networking",
  "Hand Tools & Hardware",
  "Power Tools",
  "Adhesives & Tapes",
  "Waterproofing & Sealants",
  "Door & Glass Hardware",
  "Furniture & Cabinet Hardware",
  "Safety & PPE",
  "Cleaning & Chemicals",
  "Services & Charges",
] as const;

export function facetConfigFor(categoryName: string): FacetDef[] {
  return [...COMMON, ...(SPECIFIC[categoryName] || [])];
}

export function categorySort(name: string): number {
  const index = CONSTRUCTION_CATEGORIES.indexOf(name as (typeof CONSTRUCTION_CATEGORIES)[number]);
  if (index >= 0) return index;
  if (name === "Customize Your Stuff") return 50;
  return 40;
}
