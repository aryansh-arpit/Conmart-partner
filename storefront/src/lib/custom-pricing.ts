export type CustomMeasure = "frame3" | "frame4" | "area" | "length" | "flat";

export type CustomPriceInput = {
  enabled: boolean;
  measure: CustomMeasure;
  ratePaise: number;
  widthFt: number;
  heightFt: number;
  lengthFt: number;
  addonsPaise: number;
};

export type CustomPriceResult =
  | { ok: true; measureQty: number; materialPaise: number; totalPaise: number }
  | { ok: false; error: string };

function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function customPrice(input: CustomPriceInput): CustomPriceResult {
  if (!input.enabled || !Number.isFinite(input.ratePaise) || input.ratePaise <= 0) {
    return { ok: false, error: "This option has no confirmed rate. Request a quote." };
  }
  const width = Number(input.widthFt) || 0;
  const height = Number(input.heightFt) || 0;
  const length = Number(input.lengthFt) || 0;
  const addons = Math.max(0, Math.round(input.addonsPaise || 0));
  let measureQty = 0;
  if (input.measure === "flat") measureQty = 1;
  else if (input.measure === "area") {
    if (width <= 0 || height <= 0) return { ok: false, error: "Enter width and height in feet." };
    measureQty = width * height;
  } else if (input.measure === "length") {
    const run = length > 0 ? length : width;
    if (run <= 0) return { ok: false, error: "Enter the length in feet." };
    measureQty = run;
  } else if (input.measure === "frame4") {
    if (width <= 0 || height <= 0) return { ok: false, error: "Enter width and height in feet." };
    measureQty = 2 * (width + height);
  } else {
    if (width <= 0 || height <= 0) return { ok: false, error: "Enter width and height in feet." };
    measureQty = 2 * height + width;
  }
  measureQty = roundQty(measureQty);
  const materialPaise = Math.round(measureQty * input.ratePaise);
  return { ok: true, measureQty, materialPaise, totalPaise: materialPaise + addons };
}

export function lowestCustomEstimate(input: {
  enabled: boolean;
  measure: "frame3" | "area" | "length" | "flat";
  rates: { ratePaise: number }[];
  sizes: { widthFt: number; heightFt: number }[];
}): number {
  let lowest = 0;
  for (const rate of input.rates) {
    if (input.measure === "flat" || !input.sizes.length) {
      const priced = customPrice({
        enabled: input.enabled,
        measure: input.measure,
        ratePaise: rate.ratePaise,
        widthFt: 0,
        heightFt: 0,
        lengthFt: 0,
        addonsPaise: 0,
      });
      if (priced.ok && (lowest === 0 || priced.totalPaise < lowest)) lowest = priced.totalPaise;
      continue;
    }
    for (const size of input.sizes) {
      const priced = customPrice({
        enabled: input.enabled,
        measure: input.measure,
        ratePaise: rate.ratePaise,
        widthFt: size.widthFt,
        heightFt: size.heightFt,
        lengthFt: input.measure === "length" ? size.widthFt : 0,
        addonsPaise: 0,
      });
      if (priced.ok && (lowest === 0 || priced.totalPaise < lowest)) lowest = priced.totalPaise;
    }
  }
  return lowest;
}
