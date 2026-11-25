import test from "node:test";
import assert from "node:assert/strict";
import {
  abnormalSoakBatches,
  categoryTotals,
  formatHKD,
  formatSignedHKD,
  formatSignedWeight,
  formatWeight,
  isLowStock,
  isPriceSpike,
  isYieldAbnormal,
  lowStockSkus,
  priceChange,
  stockValue,
  totalStockValue,
  totalVarianceValue,
  varianceQty,
  varianceValue,
  yieldRate,
} from "./calc";
import { createIntakeRequestSchema, newSkuInputSchema } from "./schemas";
import type { Sku, SoakBatch, StockCount } from "./schemas";

const sampleSkus: Sku[] = [
  {
    id: "abalone-sa-20",
    name: "南非乾鮑 20頭",
    category: "鮑魚",
    unit: "斤",
    unitPrice: 6800,
    theoreticalQty: 12.5,
    minQty: 8.0,
    yieldStd: 2.2,
    headCount: 20,
  },
  {
    id: "abalone-au-30",
    name: "澳洲青邊鮑 30頭",
    category: "鮑魚",
    unit: "斤",
    unitPrice: 5520,
    theoreticalQty: 4.2,
    minQty: 5.0,
    yieldStd: 2.1,
    headCount: 30,
  },
  {
    id: "maw-brazil-cod",
    name: "巴西鱈魚膠",
    category: "花膠",
    unit: "斤",
    unitPrice: 3800,
    theoreticalQty: 6.8,
    minQty: 5.0,
    yieldStd: 4.0,
  },
  {
    id: "sc-au-bald",
    name: "澳洲禿參",
    category: "海參",
    unit: "斤",
    unitPrice: 2850,
    theoreticalQty: 9.2,
    minQty: 6.0,
    yieldStd: 5.5,
  },
];

test("stockValue computes theoreticalQty * unitPrice", () => {
  assert.equal(stockValue(sampleSkus[0]), 85000);
  assert.equal(stockValue({ theoreticalQty: 0, unitPrice: 5000 }), 0);
});

test("yieldRate and isYieldAbnormal follow 0.9x standard threshold", () => {
  const abnormalBatch: SoakBatch = {
    id: "b1",
    skuId: "maw-brazil-cod",
    batchNo: "FM-1110",
    dryWeight: 1.0,
    wetWeight: 3.1,
    startedAt: "2026-11-10",
    finishedAt: "2026-11-12",
  };
  const boundaryBatch: SoakBatch = {
    id: "b2",
    skuId: "maw-brazil-cod",
    batchNo: "FM-1111",
    dryWeight: 1.0,
    wetWeight: 3.6, // exactly 4.0 * 0.9 -> normal
    startedAt: "2026-11-11",
    finishedAt: "2026-11-13",
  };
  const pendingBatch: SoakBatch = {
    id: "b3",
    skuId: "maw-brazil-cod",
    batchNo: "FM-1112",
    dryWeight: 1.0,
    wetWeight: null,
    startedAt: "2026-11-18",
  };

  assert.equal(yieldRate(abnormalBatch), 3.1);
  assert.equal(yieldRate(pendingBatch), null);
  assert.equal(yieldRate({ dryWeight: 0, wetWeight: 5 }), null);

  assert.equal(isYieldAbnormal(abnormalBatch, sampleSkus[2]), true);
  assert.equal(isYieldAbnormal(boundaryBatch, sampleSkus[2]), false);
  assert.equal(isYieldAbnormal(pendingBatch, sampleSkus[2]), false);
  assert.equal(abnormalSoakBatches([abnormalBatch, boundaryBatch, pendingBatch], sampleSkus).length, 1);
});

test("varianceQty and varianceValue distinguish positive and negative stock count differences", () => {
  // South African abalone: actual 12.1 vs theoretical 12.5 => -0.4 * 6800 = -2720
  assert.equal(varianceQty(sampleSkus[0], 12.1), -0.4);
  assert.equal(varianceValue(sampleSkus[0], 12.1), -2720);

  // Australian bald sea cucumber: actual 9.5 vs theoretical 9.2 => +0.3 * 2850 = +855
  assert.equal(varianceQty(sampleSkus[3], 9.5), 0.3);
  assert.equal(varianceValue(sampleSkus[3], 9.5), 855);

  const count: StockCount = {
    id: "c1",
    date: "2026-11-18",
    items: [
      { skuId: "abalone-sa-20", actualQty: 12.1 },
      { skuId: "sc-au-bald", actualQty: 9.5 },
    ],
  };
  assert.equal(totalVarianceValue(sampleSkus, count), -1865);
});

test("isLowStock and lowStockSkus detect items strictly below minQty", () => {
  assert.equal(isLowStock(sampleSkus[0]), false);
  assert.equal(isLowStock(sampleSkus[1]), true);
  assert.equal(isLowStock({ theoreticalQty: 5.0, minQty: 5.0 }), false);
  assert.deepEqual(
    lowStockSkus(sampleSkus).map((s) => s.id),
    ["abalone-au-30"]
  );
});

test("priceChange and isPriceSpike trigger strictly above 1%", () => {
  assert.ok(Math.abs(priceChange(3880, 3800) - 0.0210526) < 0.0001);
  assert.equal(isPriceSpike(3880, 3800), true);
  assert.equal(isPriceSpike(3838, 3800), false); // exactly +1.0%
  assert.equal(isPriceSpike(3700, 3800), false);
  assert.equal(priceChange(100, 0), 0);
});

test("categoryTotals and totalStockValue aggregate consistently", () => {
  const totals = categoryTotals(sampleSkus);
  assert.equal(totals.length, 4);
  const sumByCat = totals.reduce((acc, row) => acc + row.value, 0);
  assert.equal(sumByCat, totalStockValue(sampleSkus));
});

test("HKD formatting outputs zh-HK currency strings with explicit signs", () => {
  assert.match(formatHKD(85000), /85,000/);
  assert.match(formatSignedHKD(855), /^\+.*855/);
  assert.match(formatSignedHKD(-2720), /^-.*2,720/);
});

test("weight formatting keeps 1-decimal alignment and preserves 2nd decimal for HK tael weights", () => {
  assert.equal(formatWeight(12.5), "12.5");
  assert.equal(formatWeight(5), "5.0");
  assert.equal(formatWeight(0.25), "0.25");
  assert.equal(formatSignedWeight(0.25), "+0.25");
  assert.equal(formatSignedWeight(-0.25), "-0.25");
  assert.equal(formatSignedWeight(-0.4), "-0.4");
  assert.equal(formatSignedWeight(0.001), "0.0");
});

test("Zod schemas validate valid intake/SKU requests and reject invalid payloads", () => {
  const valid = createIntakeRequestSchema.safeParse({
    supplier: "永利海味",
    invoiceNo: "INV-001",
    date: "2026-11-19",
    source: "ocr",
    lines: [
      {
        rawName: "南非乾鮑 20頭",
        skuId: "abalone-sa-20",
        qty: 3,
        unit: "斤",
        unitPrice: 6800,
        confidence: 0.95,
      },
    ],
  });
  assert.equal(valid.success, true);

  const invalid = createIntakeRequestSchema.safeParse({
    supplier: "永利海味",
    source: "ocr",
    lines: [
      {
        rawName: "南非乾鮑",
        skuId: "",
        qty: -2,
        unit: "斤",
        unitPrice: 6800,
        confidence: 1.5,
      },
    ],
  });
  assert.equal(invalid.success, false);

  const validNewSku = newSkuInputSchema.safeParse({
    name: "日本吉品鮑 25頭",
    category: "鮑魚",
    unit: "斤",
    minQty: 4,
    yieldStd: 2.3,
  });
  assert.equal(validNewSku.success, true);
});
