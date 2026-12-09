import test from "node:test";
import assert from "node:assert/strict";
import { SEED_SKUS } from "../src/lib/data/seed";
import { mapOcrRawToReview, matchSkuForOcrItem } from "./ocr-mapper";
import type { OcrRawOutput, Sku } from "../src/lib/schemas";

const pricedSeedSkus: Sku[] = SEED_SKUS.map((s) => {
  if (s.id === "sku-005") return { ...s, unitPrice: 6800 };
  if (s.id === "sku-018") return { ...s, unitPrice: 3800 };
  if (s.id === "sku-019") return { ...s, unitPrice: 2850 };
  return s;
});

test("mapOcrRawToReview handles non-invoice photos cleanly without 422", () => {
  const raw: OcrRawOutput = {
    is_invoice: false,
    supplier: { value: null, confidence: 0 },
    invoice_no: { value: null, confidence: 0 },
    date: { value: null, confidence: 0 },
    items: [],
    total: { value: null, confidence: 0 },
    checks: { line_math_ok: true, sum_matches_total: true },
    warnings: [],
  };

  const result = mapOcrRawToReview(raw, pricedSeedSkus);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.data.isInvoice, false);
  assert.equal(result.data.lines.length, 0);
  assert.equal(result.data.warnings.length, 1);
  assert.match(result.data.warnings[0], /唔係送貨單/);
});

test("mapOcrRawToReview matches real CSV SKUs, converts HK 両 to 斤, and flags price spike", () => {
  const sku005 = pricedSeedSkus.find((s) => s.id === "sku-005")!;
  const sku018 = pricedSeedSkus.find((s) => s.id === "sku-018")!;

  const raw: OcrRawOutput = {
    is_invoice: true,
    supplier: { value: "永利海味批發", confidence: 0.95 },
    invoice_no: { value: "INV-20261124-01", confidence: 0.92 },
    date: { value: "2026-11-24", confidence: 0.98 },
    items: [
      {
        line: 1,
        name_raw: sku005.name,
        name_normalized: sku005.name,
        category: "abalone",
        spec: null,
        qty: 2,
        unit: sku005.unit,
        unit_price: 6800,
        subtotal: 13600,
        confidence: { name: 0.95, qty: 0.96, unit_price: 0.95, subtotal: 0.95 },
      },
      {
        line: 2,
        name_raw: sku018.name,
        name_normalized: sku018.name,
        category: "fish_maw",
        spec: null,
        qty: 8,
        unit: "両",
        unit_price: 250, // 250 * 16 = 4000 / 斤 vs baseline 3800 (+5.26% spike!)
        subtotal: 2000,
        confidence: { name: 0.9, qty: 0.85, unit_price: 0.72, subtotal: 0.8 },
      },
    ],
    total: { value: 15600, confidence: 0.95 },
    checks: { line_math_ok: true, sum_matches_total: true },
    warnings: [],
  };

  const result = mapOcrRawToReview(raw, pricedSeedSkus);
  assert.equal(result.ok, true);
  if (!result.ok) return;

  const { lines, checks, computedTotal } = result.data;
  assert.equal(lines.length, 2);
  assert.equal(checks.lineMathOk, true);
  assert.equal(checks.sumMatchesTotal, true);
  assert.equal(computedTotal, 15600);

  assert.equal(lines[0].skuId, "sku-005");
  assert.equal(lines[0].unitConverted, false);
  assert.equal(lines[0].isPriceSpike, false);

  assert.equal(lines[1].skuId, "sku-018");
  assert.equal(lines[1].unitConverted, true);
  assert.equal(lines[1].rawQty, 8);
  assert.equal(lines[1].rawUnit, "両");
  assert.equal(lines[1].qty, 0.5);
  assert.equal(lines[1].unit, "斤");
  assert.equal(lines[1].unitPrice, 4000);
  assert.equal(lines[1].previousUnitPrice, 3800);
  assert.equal(lines[1].isPriceSpike, true);
  assert.equal(lines[1].confidence, 0.72);
});

test("mapOcrRawToReview catches blurry null prices and arithmetic discrepancies", () => {
  const sku019 = pricedSeedSkus.find((s) => s.id === "sku-019")!;

  const raw: OcrRawOutput = {
    is_invoice: true,
    supplier: { value: "同興參茸", confidence: 0.88 },
    invoice_no: { value: null, confidence: 0.2 },
    date: { value: null, confidence: 0.1 },
    items: [
      {
        line: 1,
        name_raw: sku019.name,
        name_normalized: sku019.name,
        category: "sea_cucumber",
        spec: null,
        qty: 2,
        unit: sku019.unit,
        unit_price: 2850,
        subtotal: 5000, // wrong math: should be 5700
        confidence: { name: 0.92, qty: 0.9, unit_price: 0.88, subtotal: 0.85 },
      },
      {
        line: 2,
        name_raw: "花膠",
        name_normalized: "花膠",
        category: "fish_maw",
        spec: null,
        qty: 1,
        unit: "斤",
        unit_price: null, // stained / blurry
        subtotal: null,
        confidence: { name: 0.9, qty: 0.85, unit_price: 0.2, subtotal: 0.2 },
      },
    ],
    total: { value: 25000, confidence: 0.6 },
    checks: { line_math_ok: true, sum_matches_total: true },
    warnings: ["第2行單價第一位數字有污漬，睇唔到"],
  };

  const result = mapOcrRawToReview(raw, pricedSeedSkus);
  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.equal(result.data.lines[0].skuId, "sku-019");
  assert.equal(result.data.lines[0].lineMathOk, false);
  // Generic "花膠" should not guess among multiple fish maw SKUs
  assert.equal(result.data.lines[1].skuId, null);
  assert.equal(result.data.lines[1].unitPrice, null);
  assert.equal(result.data.checks.lineMathOk, false);
  assert.equal(result.data.checks.sumMatchesTotal, false);
  assert.ok(result.data.warnings.some((w) => w.includes("小計驗算不符")));
  assert.ok(result.data.warnings.some((w) => w.includes("總計")));
  assert.ok(result.data.warnings.some((w) => w.includes("污漬")));
});

test("matchSkuForOcrItem matches new categories (wine/tea) and ignores unknown other items", () => {
  const wineSku = SEED_SKUS.find((s) => s.category === "酒類")!;
  const matchedWine = matchSkuForOcrItem(
    {
      line: 1,
      name_raw: wineSku.name,
      name_normalized: wineSku.name,
      category: "wine",
      spec: null,
      qty: 2,
      unit: "樽",
      unit_price: 1800,
      subtotal: 3600,
      confidence: { name: 0.9, qty: 0.9, unit_price: 0.9, subtotal: 0.9 },
    },
    SEED_SKUS
  );
  assert.equal(matchedWine.sku?.id, wineSku.id);

  const otherItem = matchSkuForOcrItem(
    {
      line: 2,
      name_raw: "完全無關的廚房雜項器皿",
      name_normalized: "完全無關的廚房雜項器皿",
      category: "other",
      spec: null,
      qty: 1,
      unit: "件",
      unit_price: 120,
      subtotal: 120,
      confidence: { name: 0.85, qty: 0.9, unit_price: 0.9, subtotal: 0.9 },
    },
    SEED_SKUS
  );
  assert.equal(otherItem.sku, null);
});

test("mapOcrRawToReview rejects malformed schema payloads", () => {
  const bad = mapOcrRawToReview({ is_invoice: "yes", items: "none" }, SEED_SKUS);
  assert.equal(bad.ok, false);

  const badDate = mapOcrRawToReview(
    {
      is_invoice: true,
      supplier: { value: "測試", confidence: 0.9 },
      invoice_no: { value: null, confidence: 0 },
      date: { value: "2026-02-31", confidence: 0.9 }, // invalid calendar date
      items: [],
      total: { value: 0, confidence: 0.9 },
      checks: { line_math_ok: true, sum_matches_total: true },
      warnings: [],
    },
    SEED_SKUS
  );
  assert.equal(badDate.ok, false);
});
