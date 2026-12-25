const MIX: Record<string, [number, number, number]> = {
  M5: [1, 5, 10],
  "M7.5": [1, 4, 8],
  M10: [1, 3, 6],
  M15: [1, 2, 4],
  M20: [1, 1.5, 3],
  M25: [1, 1, 2],
};

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function toMetres(value: number, unit: "ft" | "m" | "in" | "mm"): number {
  if (unit === "m") return value;
  if (unit === "ft") return value * 0.3048;
  if (unit === "in") return value * 0.0254;
  return value / 1000;
}

export type CementResult = {
  bags: number;
  cementKg: number;
  sandM3: number;
  sandCft: number;
  aggM3: number;
  aggCft: number;
  waterL: number;
  volumeM3: number;
};

export function cementEstimate(input: {
  length: number;
  width: number;
  thickness: number;
  lengthUnit: "ft" | "m";
  thicknessUnit: "in" | "ft" | "mm" | "m";
  count: number;
  mix: string;
  wastagePct: number;
}): CementResult {
  const ratio = MIX[input.mix] || MIX.M20;
  const length = toMetres(input.length, input.lengthUnit);
  const width = toMetres(input.width, input.lengthUnit);
  const thickness = toMetres(input.thickness, input.thicknessUnit);
  const count = Math.max(1, input.count || 1);
  const wastage = clamp(input.wastagePct, 0, 20) / 100;
  const volumeM3 = Math.max(0, length * width * thickness * count);
  const ordered = volumeM3 * (1 + wastage);
  const dry = ordered * 1.54;
  const parts = ratio[0] + ratio[1] + ratio[2];
  const cementKg = dry * (ratio[0] / parts) * 1440;
  const sandM3 = dry * (ratio[1] / parts);
  const aggM3 = dry * (ratio[2] / parts);
  return {
    bags: Math.ceil(cementKg / 50),
    cementKg,
    sandM3,
    sandCft: sandM3 * 35.3147,
    aggM3,
    aggCft: aggM3 * 35.3147,
    waterL: 0.5 * cementKg,
    volumeM3,
  };
}

export function tmtKgPerMetre(diameterMm: number): number {
  return (diameterMm * diameterMm) / 162;
}

export type TmtLine = { diameterMm: number; kg: number; bars: number };

export function tmtEstimate(input: {
  mode: "lengths" | "kg";
  rows: { diameterMm: number; lengthM: number }[];
  totalKg: number;
  wastagePct: number;
}): { totalKg: number; tonne: number; lines: TmtLine[] } {
  const wastage = clamp(input.wastagePct, 0, 20) / 100;
  if (input.mode === "kg") {
    const totalKg = Math.max(0, input.totalKg) * (1 + wastage);
    return { totalKg, tonne: totalKg / 1000, lines: [] };
  }
  const lines = input.rows
    .filter((row) => row.diameterMm > 0 && row.lengthM > 0)
    .map((row) => {
      const perM = tmtKgPerMetre(row.diameterMm);
      const kg = perM * row.lengthM * (1 + wastage);
      return { diameterMm: row.diameterMm, kg, bars: Math.ceil(kg / (12 * perM)) };
    });
  const totalKg = lines.reduce((sum, line) => sum + line.kg, 0);
  return { totalKg, tonne: totalKg / 1000, lines };
}

export function tileEstimate(input: {
  rooms: { length: number; width: number }[];
  unit: "ft" | "m";
  deductionSqft: number;
  wastagePct: number;
  coverageSqft: number;
}): { areaSqft: number; orderedSqft: number; boxes: number } {
  const factor = input.unit === "m" ? 10.7639 : 1;
  const raw = input.rooms.reduce((sum, room) => sum + Math.max(0, room.length) * Math.max(0, room.width) * factor, 0);
  const areaSqft = Math.max(0, raw - Math.max(0, input.deductionSqft));
  const orderedSqft = areaSqft * (1 + clamp(input.wastagePct, 0, 30) / 100);
  const coverage = input.coverageSqft > 0 ? input.coverageSqft : 16;
  return { areaSqft, orderedSqft, boxes: Math.ceil(orderedSqft / coverage) };
}

export function paintEstimate(input: {
  rooms: { length: number; width: number; height: number }[];
  unit: "ft" | "m";
  ceiling: boolean;
  doors: number;
  windows: number;
  coats: number;
  coverage: number;
  tinL: number;
}): { areaSqft: number; litres: number; tins: number; puttyKg: number } {
  const factor = input.unit === "m" ? 10.7639 : 1;
  let area = 0;
  for (const room of input.rooms) {
    const l = room.length * Math.sqrt(factor);
    const w = room.width * Math.sqrt(factor);
    const h = room.height * Math.sqrt(factor);
    const wall = input.unit === "m" ? 2 * (room.length + room.width) * room.height * 10.7639 : 2 * (l + w) * h;
    const ceil = input.ceiling ? (input.unit === "m" ? room.length * room.width * 10.7639 : l * w) : 0;
    area += wall + ceil;
  }
  const openings = input.doors * 21 + input.windows * 16;
  const areaSqft = Math.max(0, area - (openings > 5.38 ? openings : 0));
  const litres = input.coverage > 0 ? (areaSqft / input.coverage) * (input.coats / 2) : 0;
  const tin = input.tinL > 0 ? input.tinL : 4;
  return { areaSqft, litres, tins: Math.ceil(litres / tin), puttyKg: areaSqft / 12.5 };
}
