import {
  ACCOUNT_IDS,
  ACCOUNT_LABELS,
  CATEGORIES,
  CATEGORY_META,
  CORE_STOCK_CATEGORIES,
} from "./schemas.ts";
import type {
  AccountId,
  Category,
  Sku,
  SoakBatch,
  StockCount,
} from "./schemas.ts";

/** Yield abnormality threshold: below 90% of standard yield multiplier. */
export const YIELD_ABNORMAL_RATIO = 0.9;

/** Price increase alert threshold: strictly greater than 1%. */
export const PRICE_SPIKE_THRESHOLD = 0.01;

/** Low OCR confidence threshold: strictly below 80%. */
export const LOW_CONFIDENCE_THRESHOLD = 0.8;

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/** stockValue(sku) = theoreticalQty * unitPrice (2-decimal precision for fractional prices) */
export function stockValue(sku: Pick<Sku, "theoreticalQty" | "unitPrice">): number {
  if (!Number.isFinite(sku.theoreticalQty) || !Number.isFinite(sku.unitPrice)) return 0;
  return round2(sku.theoreticalQty * sku.unitPrice);
}

/** yieldRate(batch) = wetWeight / dryWeight, or null if not yet finished or invalid dryWeight. */
export function yieldRate(batch: Pick<SoakBatch, "dryWeight" | "wetWeight">): number | null {
  if (batch.wetWeight === null || !Number.isFinite(batch.wetWeight)) return null;
  if (!Number.isFinite(batch.dryWeight) || batch.dryWeight <= 0) return null;
  return batch.wetWeight / batch.dryWeight;
}

/** isYieldAbnormal(batch, sku) = yieldRate < yieldStd * 0.9 */
export function isYieldAbnormal(
  batch: Pick<SoakBatch, "dryWeight" | "wetWeight">,
  sku: Pick<Sku, "yieldStd"> | undefined
): boolean {
  if (!sku || !Number.isFinite(sku.yieldStd) || sku.yieldStd <= 0) return false;
  const rate = yieldRate(batch);
  if (rate === null) return false;
  return rate < sku.yieldStd * YIELD_ABNORMAL_RATIO - 1e-9;
}

/** varianceQty(sku, actual) = actual - theoreticalQty */
export function varianceQty(sku: Pick<Sku, "theoreticalQty">, actual: number): number {
  if (!Number.isFinite(sku.theoreticalQty) || !Number.isFinite(actual)) return 0;
  return round2(actual - sku.theoreticalQty);
}

/** varianceValue(sku, actual) = varianceQty * unitPrice */
export function varianceValue(
  sku: Pick<Sku, "theoreticalQty" | "unitPrice">,
  actual: number
): number {
  const diff = varianceQty(sku, actual);
  if (!Number.isFinite(sku.unitPrice)) return 0;
  return Math.round(diff * sku.unitPrice);
}

/** isLowStock(sku) = minQty > 0 && theoreticalQty < minQty */
export function isLowStock(sku: Pick<Sku, "theoreticalQty" | "minQty">): boolean {
  if (!Number.isFinite(sku.theoreticalQty) || !Number.isFinite(sku.minQty)) return false;
  return sku.minQty > 0 && sku.theoreticalQty < sku.minQty;
}

/** priceChange(newP, oldP) = (newP - oldP) / oldP */
export function priceChange(newPrice: number, oldPrice: number): number {
  if (!Number.isFinite(newPrice) || !Number.isFinite(oldPrice) || oldPrice <= 0) return 0;
  return (newPrice - oldPrice) / oldPrice;
}

/** Returns true when new price is strictly more than 1% above old price. */
export function isPriceSpike(newPrice: number, oldPrice: number): boolean {
  return priceChange(newPrice, oldPrice) > PRICE_SPIKE_THRESHOLD + 1e-9;
}

/** Total inventory value across all items. */
export function totalStockValue(skus: Sku[]): number {
  return round2(skus.reduce((sum, sku) => sum + stockValue(sku), 0));
}

const CORE_CATEGORY_SET = new Set<string>(CORE_STOCK_CATEGORIES);

/**
 * Inventory value aggregated across the 11 canonical stock categories plus any
 * operational invoice categories once items have been created in them.
 */
export function categoryTotals(
  skus: Sku[]
): { category: Category; accountId: AccountId; value: number; count: number; pricedCount: number }[] {
  const map = new Map<Category, { value: number; count: number; pricedCount: number }>();
  for (const cat of CATEGORIES) {
    map.set(cat, { value: 0, count: 0, pricedCount: 0 });
  }
  for (const sku of skus) {
    const entry = map.get(sku.category);
    if (entry) {
      entry.value = round2(entry.value + stockValue(sku));
      entry.count += 1;
      if (sku.unitPrice > 0) entry.pricedCount += 1;
    }
  }
  return CATEGORIES.filter(
    (category) => CORE_CATEGORY_SET.has(category) || (map.get(category)?.count ?? 0) > 0
  ).map((category) => {
    const entry = map.get(category)!;
    return {
      category,
      accountId: CATEGORY_META[category].accountId,
      value: entry.value,
      count: entry.count,
      pricedCount: entry.pricedCount,
    };
  });
}

/** Inventory value aggregated across the 3 accounting GL accounts. */
export function accountTotals(
  skus: Sku[]
): { accountId: AccountId; shortLabel: string; description: string; value: number; count: number }[] {
  const map = new Map<AccountId, { value: number; count: number }>();
  for (const accountId of ACCOUNT_IDS) {
    map.set(accountId, { value: 0, count: 0 });
  }
  for (const sku of skus) {
    const entry = map.get(sku.accountId);
    if (entry) {
      entry.value += stockValue(sku);
      entry.count += 1;
    }
  }
  return ACCOUNT_IDS.map((accountId) => {
    const entry = map.get(accountId)!;
    return {
      accountId,
      shortLabel: ACCOUNT_LABELS[accountId].shortLabel,
      description: ACCOUNT_LABELS[accountId].description,
      value: entry.value,
      count: entry.count,
    };
  });
}

/** Items currently below safety stock threshold. */
export function lowStockSkus(skus: Sku[]): Sku[] {
  return skus.filter(isLowStock);
}

/** Completed soak batches whose yield rate falls below standard * 0.9. */
export function abnormalSoakBatches(soaks: SoakBatch[], skus: Sku[]): SoakBatch[] {
  const skuMap = new Map(skus.map((s) => [s.id, s]));
  return soaks.filter((batch) => isYieldAbnormal(batch, skuMap.get(batch.skuId)));
}

/** Total monetary variance from a given stock count record against current theoretical stock. */
export function totalVarianceValue(skus: Sku[], latestCount: StockCount | undefined): number {
  if (!latestCount) return 0;
  const skuMap = new Map(skus.map((s) => [s.id, s]));
  return latestCount.items.reduce((sum, item) => {
    const sku = skuMap.get(item.skuId);
    if (!sku) return sum;
    return sum + varianceValue(sku, item.actualQty);
  }, 0);
}

/* -------------------------------------------------------------------------- */
/* Formatting Helpers (Hong Kong Dollar & Tabular Numeric Strings)            */
/* -------------------------------------------------------------------------- */

const hkdIntFormatter = new Intl.NumberFormat("zh-HK", {
  style: "currency",
  currency: "HKD",
  maximumFractionDigits: 0,
});

const hkdDecFormatter = new Intl.NumberFormat("zh-HK", {
  style: "currency",
  currency: "HKD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatHKD(amount: number): string {
  if (!Number.isFinite(amount)) return hkdIntFormatter.format(0);
  const rounded = round2(amount);
  const safe = Math.abs(rounded) < 1e-6 ? 0 : rounded;
  const hasCents = Math.abs(safe - Math.round(safe)) > 1e-6;
  return hasCents ? hkdDecFormatter.format(safe) : hkdIntFormatter.format(Math.round(safe));
}

export function formatSignedHKD(amount: number): string {
  if (!Number.isFinite(amount)) return formatHKD(0);
  const rounded = round2(amount);
  if (Math.abs(rounded) < 1e-6) return formatHKD(0);
  const absFormatted = formatHKD(Math.abs(rounded));
  return rounded > 0 ? `+${absFormatted}` : `-${absFormatted}`;
}

export function formatWeight(qty: number, decimals = 1): string {
  if (!Number.isFinite(qty)) return "0.0";
  const rounded2 = Math.round(qty * 100) / 100;
  const safe = Math.abs(rounded2) < 1e-6 ? 0 : rounded2;
  if (decimals === 1 && Math.abs(safe * 10 - Math.round(safe * 10)) > 1e-6) {
    return safe.toFixed(2);
  }
  return safe.toFixed(decimals);
}

export function formatSignedWeight(qty: number, decimals = 1): string {
  if (!Number.isFinite(qty)) return "0.0";
  const rounded2 = Math.round(qty * 100) / 100;
  if (Math.abs(rounded2) < 1e-6) return "0.0";
  const formatted = formatWeight(Math.abs(rounded2), decimals);
  return rounded2 > 0 ? `+${formatted}` : `-${formatted}`;
}

export function formatPercent(ratio: number, decimals = 1): string {
  if (!Number.isFinite(ratio)) return "0.0%";
  return `${(ratio * 100).toFixed(decimals)}%`;
}
