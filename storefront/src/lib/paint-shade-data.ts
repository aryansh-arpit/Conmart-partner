export type ShadeCatalog = "asian_paints_tint" | "enamel_ready";

export type StarterShade = {
  catalog: ShadeCatalog;
  shadeCode: string;
  shadeName: string;
  hex: string;
  family: string;
  popular: boolean;
};

export const TINT_FAMILIES = ["Whites", "Creams", "Blues", "Greens", "Greys", "Yellows", "Reds", "Browns"] as const;

export const STARTER_SHADES: StarterShade[] = [
  { catalog: "asian_paints_tint", shadeCode: "0805", shadeName: "White", hex: "#F7F6F2", family: "Whites", popular: true },
  { catalog: "asian_paints_tint", shadeCode: "0763", shadeName: "Absolute White", hex: "#FFFFFF", family: "Whites", popular: true },
  { catalog: "asian_paints_tint", shadeCode: "L164", shadeName: "Snow White", hex: "#F4F1EA", family: "Whites", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0944", shadeName: "Ivory", hex: "#F3EBD8", family: "Whites", popular: true },
  { catalog: "asian_paints_tint", shadeCode: "0L61", shadeName: "Pearl White", hex: "#F2EFE6", family: "Whites", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0951", shadeName: "Off White", hex: "#F3F0E7", family: "Whites", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0N82", shadeName: "Cotton White", hex: "#F6F4EE", family: "Whites", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0724", shadeName: "Butter Cream", hex: "#F3E2B8", family: "Creams", popular: true },
  { catalog: "asian_paints_tint", shadeCode: "8468", shadeName: "Cream", hex: "#F0DDB0", family: "Creams", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0731", shadeName: "Magnolia", hex: "#F6E7C1", family: "Creams", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "8475", shadeName: "Ivory Cream", hex: "#EED9A8", family: "Creams", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0K44", shadeName: "Vanilla Cream", hex: "#F4E4C4", family: "Creams", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0756", shadeName: "Sky Blue", hex: "#A9C9E0", family: "Blues", popular: true },
  { catalog: "asian_paints_tint", shadeCode: "0748", shadeName: "Ocean Blue", hex: "#3D6F99", family: "Blues", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0768", shadeName: "Powder Blue", hex: "#C5D8E8", family: "Blues", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0791", shadeName: "Navy Blue", hex: "#1F3A5F", family: "Blues", popular: true },
  { catalog: "asian_paints_tint", shadeCode: "0A55", shadeName: "Ice Blue", hex: "#D6E6F0", family: "Blues", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0B21", shadeName: "Aqua Blue", hex: "#7EB6C9", family: "Blues", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0738", shadeName: "Mint Green", hex: "#B7D4B0", family: "Greens", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0772", shadeName: "Olive Green", hex: "#6B7F4A", family: "Greens", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0781", shadeName: "Leaf Green", hex: "#4F8A4A", family: "Greens", popular: true },
  { catalog: "asian_paints_tint", shadeCode: "0B12", shadeName: "Sage", hex: "#A8B89A", family: "Greens", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0751", shadeName: "Sea Green", hex: "#5F9E8A", family: "Greens", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0C08", shadeName: "Pistachio", hex: "#C5D5A0", family: "Greens", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0795", shadeName: "Light Grey", hex: "#C8C9C6", family: "Greys", popular: true },
  { catalog: "asian_paints_tint", shadeCode: "0800", shadeName: "Grey", hex: "#8A8D8A", family: "Greys", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0C22", shadeName: "Charcoal", hex: "#4A4E4C", family: "Greys", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0760", shadeName: "Silver Grey", hex: "#B7B9B6", family: "Greys", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0D11", shadeName: "Smoke Grey", hex: "#9A9C99", family: "Greys", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0712", shadeName: "Lemon Yellow", hex: "#F2D24B", family: "Yellows", popular: true },
  { catalog: "asian_paints_tint", shadeCode: "0720", shadeName: "Sunshine", hex: "#F0C93A", family: "Yellows", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0708", shadeName: "Pale Yellow", hex: "#F6E7A1", family: "Yellows", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0733", shadeName: "Mustard", hex: "#D4A017", family: "Yellows", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0E17", shadeName: "Golden Yellow", hex: "#E6B325", family: "Yellows", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0612", shadeName: "Rose Pink", hex: "#E8A0B0", family: "Reds", popular: true },
  { catalog: "asian_paints_tint", shadeCode: "0620", shadeName: "Coral", hex: "#E07A6A", family: "Reds", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0633", shadeName: "Cherry Red", hex: "#C23B4A", family: "Reds", popular: true },
  { catalog: "asian_paints_tint", shadeCode: "0648", shadeName: "Blush", hex: "#F0C4C8", family: "Reds", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0601", shadeName: "Soft Pink", hex: "#F3D0D4", family: "Reds", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0655", shadeName: "Brick Red", hex: "#A33B32", family: "Reds", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0412", shadeName: "Beige Brown", hex: "#A67C52", family: "Browns", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0420", shadeName: "Chocolate", hex: "#5C3A2A", family: "Browns", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0433", shadeName: "Coffee", hex: "#6F4E37", family: "Browns", popular: true },
  { catalog: "asian_paints_tint", shadeCode: "0441", shadeName: "Terracotta", hex: "#B85C38", family: "Browns", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0450", shadeName: "Walnut", hex: "#6B4423", family: "Browns", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0F28", shadeName: "Sandstone", hex: "#C4A882", family: "Browns", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0G19", shadeName: "Almond", hex: "#D8C3A5", family: "Creams", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0H33", shadeName: "Lavender Mist", hex: "#C9C0DC", family: "Blues", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0J07", shadeName: "Morning Dew", hex: "#D5E4D8", family: "Greens", popular: false },
  { catalog: "asian_paints_tint", shadeCode: "0K90", shadeName: "Warm Grey", hex: "#B5AFA6", family: "Greys", popular: false },
  { catalog: "enamel_ready", shadeCode: "0765", shadeName: "Morning Glory", hex: "#F4C4B0", family: "Reds", popular: true },
  { catalog: "enamel_ready", shadeCode: "L126", shadeName: "Sugared Nut", hex: "#C9A57A", family: "Browns", popular: true },
  { catalog: "enamel_ready", shadeCode: "0J32", shadeName: "Blue Bell White", hex: "#E4EAF0", family: "Whites", popular: true },
  { catalog: "enamel_ready", shadeCode: "0908", shadeName: "White", hex: "#F8F8F6", family: "Whites", popular: true },
  { catalog: "enamel_ready", shadeCode: "0520", shadeName: "Signal Red", hex: "#D32F2F", family: "Reds", popular: true },
  { catalog: "enamel_ready", shadeCode: "0801", shadeName: "Black", hex: "#1C1C1C", family: "Greys", popular: true },
  { catalog: "enamel_ready", shadeCode: "4289", shadeName: "Special Teak", hex: "#8A5A32", family: "Browns", popular: true },
  { catalog: "enamel_ready", shadeCode: "4264", shadeName: "Timber Brown", hex: "#6E4B32", family: "Browns", popular: true },
];

export const TINT_SKUS = ["PRD-0175", "PRD-0176", "PRD-0177", "PRD-0189", "PRD-0190", "PRD-0191", "PRD-0200"] as const;
export const ENAMEL_SKUS = ["PRD-0280", "PRD-0281"] as const;

export const TINT_NAME_HINTS = [
  "Tractor Emulsion — Colour",
  "Premium Emulsion Paints — Colour",
  "Royale luxury emulsion paint",
  "Ace — Colour",
  "Apex — Colour",
  "Apex Ultima — Colour",
  "Apex Ultima Protek — Colour",
];

export const ENAMEL_NAME_HINTS = ["Apcolite Premium Glossy Enamel", "Apcolite Premium Satin Enamel"];
