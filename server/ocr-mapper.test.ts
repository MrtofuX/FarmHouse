import test from "node:test";
import assert from "node:assert/strict";
import { SEED_SKUS } from "../src/lib/data/seed";
import { mapOcrRawToReview, matchSkuForOcrItem } from "./ocr-mapper";
import type { OcrRawOutput } from "../src/lib/schemas";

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

  const result = mapOcrRawToReview(raw, SEED_SKUS);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.data.isInvoice, false);
  assert.equal(result.data.lines.length, 0);
  assert.equal(result.data.warnings.length, 1);
  assert.match(result.data.warnings[0], /唔係送貨單/);
});

test("mapOcrRawToReview matches SKUs, converts HK 兩 to 斤, and flags price spike", () => {
  const raw: OcrRawOutput = {
    is_invoice: true,
    supplier: { value: "永利海味批發", confidence: 0.95 },
    invoice_no: { value: "INV-20261124-01", confidence: 0.92 },
    date: { value: "2026-11-24", confidence: 0.98 },
    items: [
      {
        line: 1,
        name_raw: "南非鮑 20頭",
        name_normalized: "南非乾鮑",
        category: "abalone",
        spec: "20頭",
        qty: 2,
        unit: "斤",
        unit_price: 6800,
        subtotal: 13600,
        confidence: { name: 0.95, qty: 0.96, unit_price: 0.95, subtotal: 0.95 },
      },
      {
        line: 2,
        name_raw: "巴西頂級鱈魚膠",
        name_normalized: "巴西鱈魚膠",
        category: "fish_maw",
        spec: null,
        qty: 8,
        unit: "両",
        unit_price: 250, // 250 * 16 = 4000 / 斤 vs seed 3800 (+5.26% spike!)
        subtotal: 2000,
        confidence: { name: 0.9, qty: 0.85, unit_price: 0.72, subtotal: 0.8 },
      },
    ],
    total: { value: 15600, confidence: 0.95 },
    checks: { line_math_ok: true, sum_matches_total: true },
    warnings: [],
  };

  const result = mapOcrRawToReview(raw, SEED_SKUS);
  assert.equal(result.ok, true);
  if (!result.ok) return;

  const { lines, checks, computedTotal } = result.data;
  assert.equal(lines.length, 2);
  assert.equal(checks.lineMathOk, true);
  assert.equal(checks.sumMatchesTotal, true);
  assert.equal(computedTotal, 15600);

  // Line 1: South African 20-head abalone matched accurately
  assert.equal(lines[0].skuId, "abalone-sa-20");
  assert.equal(lines[0].unitConverted, false);
  assert.equal(lines[0].isPriceSpike, false);

  // Line 2: Brazil cod fish maw matched + 両 converted to 斤 + price spike flagged
  assert.equal(lines[1].skuId, "maw-brazil-cod");
  assert.equal(lines[1].unitConverted, true);
  assert.equal(lines[1].rawQty, 8);
  assert.equal(lines[1].rawUnit, "両");
  assert.equal(lines[1].qty, 0.5);
  assert.equal(lines[1].unit, "斤");
  assert.equal(lines[1].unitPrice, 4000);
  assert.equal(lines[1].previousUnitPrice, 3800);
  assert.equal(lines[1].isPriceSpike, true);
  assert.equal(lines[1].confidence, 0.72); // min(0.9, 0.85, 0.72)
});

test("mapOcrRawToReview catches blurry null prices and arithmetic discrepancies", () => {
  const raw: OcrRawOutput = {
    is_invoice: true,
    supplier: { value: "同興參茸", confidence: 0.88 },
    invoice_no: { value: null, confidence: 0.2 },
    date: { value: null, confidence: 0.1 },
    items: [
      {
        line: 1,
        name_raw: "關東遼參",
        name_normalized: "日本關東遼參",
        category: "sea_cucumber",
        spec: null,
        qty: 2,
        unit: "斤",
        unit_price: 9800,
        subtotal: 18000, // wrong math: should be 19600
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

  const result = mapOcrRawToReview(raw, SEED_SKUS);
  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.equal(result.data.lines[0].skuId, "sc-jp-kanto");
  assert.equal(result.data.lines[0].lineMathOk, false);
  // Generic "花膠" should not guess among the 3 fish maw SKUs
  assert.equal(result.data.lines[1].skuId, null);
  assert.equal(result.data.lines[1].unitPrice, null);
  assert.equal(result.data.checks.lineMathOk, false);
  assert.equal(result.data.checks.sumMatchesTotal, false);
  assert.ok(result.data.warnings.some((w) => w.includes("小計驗算不符")));
  assert.ok(result.data.warnings.some((w) => w.includes("總計")));
  assert.ok(result.data.warnings.some((w) => w.includes("污漬")));
});

test("matchSkuForOcrItem prevents matching wrong head count abalone and ignores unknown other items", () => {
  const wrongHead = matchSkuForOcrItem(
    {
      line: 1,
      name_raw: "南非乾鮑 40頭",
      name_normalized: "南非乾鮑",
      category: "abalone",
      spec: "40頭",
      qty: 1,
      unit: "斤",
      unit_price: 4200,
      subtotal: 4200,
      confidence: { name: 0.9, qty: 0.9, unit_price: 0.9, subtotal: 0.9 },
    },
    SEED_SKUS
  );
  assert.equal(wrongHead.sku, null);

  const otherItem = matchSkuForOcrItem(
    {
      line: 2,
      name_raw: "日本宗谷元貝 M級",
      name_normalized: "日本宗谷元貝",
      category: "other",
      spec: "M級",
      qty: 1.5,
      unit: "斤",
      unit_price: 1480,
      subtotal: 2220,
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
