import { isPriceSpike, priceChange, round2 } from "../src/lib/calc.js";
import { ocrRawOutputSchema } from "../src/lib/schemas.js";
import type {
  Category,
  OcrCategory,
  OcrRawItem,
  OcrRawOutput,
  OcrReviewLine,
  OcrReviewPayload,
  Sku,
} from "../src/lib/schemas.js";
import { convertQuantityAndPrice, normalizeUnit } from "./units.js";

const OCR_CATEGORY_TO_SYSTEM: Record<OcrCategory, Category | null> = {
  abalone: "鮑魚",
  sea_cucumber: "海參",
  shark_fin: "魚翅",
  fish_maw: "花膠",
  other: null,
};

const CHAR_NORMALIZE_MAP: Record<string, string> = {
  鲍: "鮑",
  参: "參",
  鱼: "魚",
  胶: "膠",
  边: "邊",
  东: "東",
  辽: "遼",
  秃: "禿",
  干: "乾",
  头: "頭",
  顶: "頂",
  级: "級",
  网: "網",
  两: "兩",
  両: "兩",
  拣: "揀",
  婆: "婆",
  猪: "豬",
};

function normalizeCjkText(input: string): string {
  let out = input.trim().toLowerCase();
  let mapped = "";
  for (const ch of out) {
    mapped += CHAR_NORMALIZE_MAP[ch] ?? ch;
  }
  out = mapped
    .replace(/魚肚/g, "花膠")
    .replace(/[（()）【】[\]\-_/·・,，。:：\s]+/g, "");
  return out;
}

function extractHeadCount(...texts: (string | null | undefined)[]): number | null {
  for (const raw of texts) {
    if (!raw) continue;
    const match = raw.match(/(\d{1,3})\s*[頭头]/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isInteger(n) && n > 0) return n;
    }
  }
  return null;
}

function bigrams(str: string): Set<string> {
  const set = new Set<string>();
  if (str.length < 2) {
    if (str.length === 1) set.add(str);
    return set;
  }
  for (let i = 0; i < str.length - 1; i++) {
    set.add(str.slice(i, i + 2));
  }
  return set;
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const setA = bigrams(a);
  const setB = bigrams(b);
  let overlap = 0;
  for (const bg of setA) {
    if (setB.has(bg)) overlap += 1;
  }
  return (2 * overlap) / (setA.size + setB.size);
}

function scoreSkuCandidate(item: OcrRawItem, sku: Sku): number {
  const skuNorm = normalizeCjkText(sku.name);
  const queryCombined = normalizeCjkText(
    `${item.name_normalized}${item.spec ?? ""}`
  );
  const queryNorm = normalizeCjkText(item.name_normalized);
  const queryRaw = normalizeCjkText(item.name_raw);

  if (skuNorm === queryCombined || skuNorm === queryNorm || skuNorm === queryRaw) {
    return 1.0;
  }

  let score = Math.max(
    diceSimilarity(queryCombined, skuNorm),
    diceSimilarity(queryNorm, skuNorm),
    diceSimilarity(queryRaw, skuNorm)
  );

  // Containment bonus when normalized name is a meaningful subset (length >= 3)
  const shorterLen = Math.min(queryCombined.length, skuNorm.length);
  if (
    shorterLen >= 3 &&
    (queryCombined.includes(skuNorm) ||
      skuNorm.includes(queryCombined) ||
      (queryNorm.length >= 3 && skuNorm.includes(queryNorm)))
  ) {
    score = Math.max(score, 0.72);
  }

  // Head-count alignment (crucial for abalone / fish maw sizing)
  const itemHead = extractHeadCount(item.spec, item.name_raw, item.name_normalized);
  const skuHead = sku.headCount ?? extractHeadCount(sku.name);
  if (itemHead !== null && skuHead !== null) {
    if (itemHead === skuHead) {
      score += 0.2;
    } else {
      score -= 0.45;
    }
  }

  return Math.max(0, Math.min(1, round2(score)));
}

export interface SkuMatchResult {
  sku: Sku | null;
  matchConfidence: number;
}

/**
 * Matches a single OCR invoice item against current system SKUs.
 * Ambiguous or low-confidence matches stay `null` so the manager picks explicitly.
 */
export function matchSkuForOcrItem(item: OcrRawItem, skus: Sku[]): SkuMatchResult {
  if (skus.length === 0) {
    return { sku: null, matchConfidence: 0 };
  }

  const mappedCat = OCR_CATEGORY_TO_SYSTEM[item.category];
  const candidates =
    mappedCat !== null ? skus.filter((s) => s.category === mappedCat) : skus;

  if (candidates.length === 0) {
    return { sku: null, matchConfidence: 0 };
  }

  const scored = candidates
    .map((sku) => ({ sku, score: scoreSkuCandidate(item, sku) }))
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  const second = scored[1];
  const minThreshold = mappedCat !== null ? 0.55 : 0.72;
  const margin = second ? best.score - second.score : 1;

  if (best.score >= minThreshold && (margin >= 0.12 || best.score >= 0.85)) {
    return { sku: best.sku, matchConfidence: best.score };
  }

  return { sku: null, matchConfidence: best.score };
}

function isCloseMoney(actual: number, expected: number, minTolerance = 1): boolean {
  const tolerance = Math.max(minTolerance, Math.abs(expected) * 0.005);
  return Math.abs(actual - expected) <= tolerance;
}

export function mapOcrCategory(category: OcrCategory): Category | null {
  return OCR_CATEGORY_TO_SYSTEM[category];
}

/**
 * Parses raw LLM JSON (from prompts/ocr.md) with strict Zod validation,
 * verifies line/total arithmetic, normalizes/converts HK dried seafood units,
 * matches system SKUs, and flags price spikes (> 1%).
 */
export function mapOcrRawToReview(
  rawInput: unknown,
  skus: Sku[]
): { ok: true; data: OcrReviewPayload } | { ok: false; error: string } {
  const parsed = ocrRawOutputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.message };
  }
  return { ok: true, data: buildOcrReviewPayload(parsed.data, skus) };
}

export function buildOcrReviewPayload(
  raw: OcrRawOutput,
  skus: Sku[]
): OcrReviewPayload {
  const warnings = [...raw.warnings];

  if (!raw.is_invoice) {
    if (warnings.length === 0) {
      warnings.push("呢張相似乎唔係送貨單或發票，請重新拍攝");
    }
    return {
      isInvoice: false,
      supplier: raw.supplier.value ?? "",
      supplierConfidence: raw.supplier.confidence,
      invoiceNo: raw.invoice_no.value,
      invoiceNoConfidence: raw.invoice_no.confidence,
      date: raw.date.value,
      dateConfidence: raw.date.confidence,
      lines: [],
      total: raw.total.value,
      totalConfidence: raw.total.confidence,
      computedTotal: 0,
      checks: {
        lineMathOk: true,
        sumMatchesTotal: true,
      },
      warnings,
    };
  }

  if (raw.items.length === 0) {
    warnings.push("單據未能讀取到任何貨品行，請重新拍攝或改用手動入貨");
  }

  let allLinesMathOk = true;
  let computedTotal = 0;

  const lines: OcrReviewLine[] = raw.items.map((item) => {
    const mappedCategory = mapOcrCategory(item.category);
    const { sku, matchConfidence } = matchSkuForOcrItem(item, skus);

    // 1. Verify line arithmetic on raw invoice figures
    let lineMathOk = true;
    if (item.qty === null || item.unit_price === null) {
      lineMathOk = false;
      allLinesMathOk = false;
    } else if (item.subtotal !== null) {
      const expectedSubtotal = item.qty * item.unit_price;
      if (!isCloseMoney(item.subtotal, expectedSubtotal, 1)) {
        lineMathOk = false;
        allLinesMathOk = false;
        warnings.push(
          `第${item.line}行（${item.name_raw}）小計驗算不符：${item.qty} × ${item.unit_price} ≠ ${item.subtotal}`
        );
      }
    }

    // 2. Unit conversion when matched to a system SKU
    let qty = item.qty;
    let unit = normalizeUnit(item.unit) ?? "斤";
    let unitPrice = item.unit_price;
    let unitConverted = false;
    let conversionWarning: string | null = null;
    let compatible = true;

    if (sku) {
      const converted = convertQuantityAndPrice({
        qty: item.qty,
        unitPrice: item.unit_price,
        fromUnit: item.unit,
        toUnit: sku.unit,
      });
      qty = converted.qty;
      unit = converted.unit;
      unitPrice = converted.unitPrice;
      unitConverted = converted.converted;
      conversionWarning = converted.warning;
      compatible = converted.compatible;
      if (conversionWarning) {
        warnings.push(`第${item.line}行（${item.name_raw}）：${conversionWarning}`);
      }
    }

    // 3. Determine effective line subtotal
    const subtotal =
      item.subtotal !== null
        ? Math.round(item.subtotal)
        : item.qty !== null && item.unit_price !== null
        ? Math.round(item.qty * item.unit_price)
        : null;

    if (subtotal !== null) {
      computedTotal += subtotal;
    }

    // 4. Historical unit price comparison (only when units are compatible)
    let previousUnitPrice: number | null = null;
    let priceDiffRatio: number | null = null;
    let spike = false;

    if (sku && compatible && unitPrice !== null && sku.unitPrice > 0) {
      previousUnitPrice = sku.unitPrice;
      priceDiffRatio = round2(priceChange(unitPrice, sku.unitPrice) * 100) / 100;
      spike = isPriceSpike(unitPrice, sku.unitPrice);
    }

    const aggregateConfidence = Math.min(
      item.confidence.name,
      item.confidence.qty,
      item.confidence.unit_price
    );

    return {
      line: item.line,
      skuId: sku?.id ?? null,
      matchConfidence,
      rawName: item.name_raw,
      normalizedName: item.name_normalized,
      category: mappedCategory,
      spec: item.spec,
      rawQty: item.qty,
      rawUnit: item.unit,
      rawUnitPrice: item.unit_price,
      rawSubtotal: item.subtotal,
      qty,
      unit,
      unitPrice,
      subtotal,
      unitConverted,
      conversionWarning,
      fieldConfidence: {
        name: item.confidence.name,
        qty: item.confidence.qty,
        unitPrice: item.confidence.unit_price,
        subtotal: item.confidence.subtotal,
      },
      confidence: aggregateConfidence,
      previousUnitPrice,
      priceDiffRatio,
      isPriceSpike: spike,
      lineMathOk,
    };
  });

  // 5. Verify total sum against invoice total
  let sumMatchesTotal = true;
  if (raw.total.value !== null && lines.length > 0) {
    if (!isCloseMoney(raw.total.value, computedTotal, 2)) {
      sumMatchesTotal = false;
      warnings.push(
        `單據總計（${raw.total.value}）與各行加總（${computedTotal}）不符，請核對金額`
      );
    }
  }

  return {
    isInvoice: true,
    supplier: raw.supplier.value ?? "未知供應商",
    supplierConfidence: raw.supplier.confidence,
    invoiceNo: raw.invoice_no.value,
    invoiceNoConfidence: raw.invoice_no.confidence,
    date: raw.date.value,
    dateConfidence: raw.date.confidence,
    lines,
    total: raw.total.value,
    totalConfidence: raw.total.confidence,
    computedTotal,
    checks: {
      lineMathOk: raw.checks.line_math_ok && allLinesMathOk,
      sumMatchesTotal: raw.checks.sum_matches_total && sumMatchesTotal,
    },
    warnings: Array.from(new Set(warnings)),
  };
}
