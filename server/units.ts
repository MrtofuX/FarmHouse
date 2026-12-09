import type { Unit } from "../src/lib/schemas.ts";

/**
 * Hong Kong restaurant weight conversion table:
 * 1 斤 (catty) = 16 兩 (tael) = 600 g
 * 1 kg = 1000 g
 */
const WEIGHT_TO_GRAMS: Record<string, number> = {
  斤: 600,
  兩: 37.5, // 600 / 16
  kg: 1000,
  克: 1,
};

const UNIT_ALIASES: Record<string, string> = {
  斤: "斤",
  司馬斤: "斤",
  港斤: "斤",
  catty: "斤",
  catties: "斤",

  兩: "兩",
  両: "兩",
  两: "兩",
  tael: "兩",
  taels: "兩",

  kg: "kg",
  kgs: "kg",
  公斤: "kg",
  千克: "kg",

  g: "克",
  gm: "克",
  gms: "克",
  gram: "克",
  grams: "克",
  克: "克",
  公克: "克",

  隻: "隻",
  只: "隻",
  pcs: "隻",
  pc: "隻",
  piece: "隻",
  pieces: "隻",

  罐: "罐",
  can: "罐",
  cans: "罐",
  tin: "罐",
  tins: "罐",

  樽: "樽",
  瓶: "樽",
  支: "樽",
  bottle: "樽",
  bottles: "樽",

  條: "條",
  条: "條",
  strip: "條",

  盒: "盒",
  禮盒: "盒",
  box: "盒",
  boxes: "盒",

  包: "包",
  袋: "包",
  pack: "包",
  packs: "包",
  bag: "包",
  bags: "包",

  件: "件",
};

function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function normalizeUnit(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^[／/]+|[。.,，、]+$/g, "")
    .trim();
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();
  return UNIT_ALIASES[cleaned] ?? UNIT_ALIASES[lower] ?? cleaned;
}

export function isWeightUnit(unit: string | null | undefined): boolean {
  const norm = normalizeUnit(unit);
  return norm !== null && norm in WEIGHT_TO_GRAMS;
}

export interface UnitConversionResult {
  qty: number | null;
  unit: string;
  unitPrice: number | null;
  converted: boolean;
  compatible: boolean;
  warning: string | null;
}

export function convertQuantityAndPrice(params: {
  qty: number | null;
  unitPrice: number | null;
  fromUnit: string | null;
  toUnit: Unit;
}): UnitConversionResult {
  const { qty, unitPrice, fromUnit, toUnit } = params;
  const normFrom = normalizeUnit(fromUnit);

  if (!normFrom) {
    return {
      qty,
      unit: toUnit,
      unitPrice,
      converted: false,
      compatible: false,
      warning: "單據未列明單位，請人工核對數量與單價",
    };
  }

  if (normFrom === toUnit) {
    return {
      qty,
      unit: toUnit,
      unitPrice,
      converted: false,
      compatible: true,
      warning: null,
    };
  }

  const fromGrams = WEIGHT_TO_GRAMS[normFrom];
  const toGrams = WEIGHT_TO_GRAMS[toUnit];

  if (fromGrams !== undefined && toGrams !== undefined) {
    const ratio = fromGrams / toGrams;
    const convertedQty =
      qty !== null && Number.isFinite(qty) ? roundTo(qty * ratio, 3) : null;
    const convertedUnitPrice =
      unitPrice !== null && Number.isFinite(unitPrice)
        ? Math.round(unitPrice / ratio)
        : null;

    return {
      qty: convertedQty,
      unit: toUnit,
      unitPrice: convertedUnitPrice,
      converted: true,
      compatible: true,
      warning: null,
    };
  }

  return {
    qty,
    unit: normFrom,
    unitPrice,
    converted: false,
    compatible: false,
    warning: `單據單位「${normFrom}」與系統品項單位「${toUnit}」不同，無法自動換算，請人工核對`,
  };
}
