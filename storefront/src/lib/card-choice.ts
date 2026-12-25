import { inferPaintShadeConfig } from "./paint-shade-data";

export function cardNeedsChoice(input: {
  listing?: string | null;
  shadeRequired?: boolean | null;
  optionCount?: number | null;
  variantCount?: number | null;
  name?: string | null;
  brand?: string | null;
}): boolean {
  if (input.listing === "custom") return true;
  if (input.shadeRequired) return true;
  if (typeof input.optionCount === "number" && input.optionCount > 1) return true;
  if (typeof input.variantCount === "number" && input.variantCount > 1) return true;
  const inferred = inferPaintShadeConfig({ name: input.name, brand: input.brand });
  return inferred.shadeRequired === 1;
}
