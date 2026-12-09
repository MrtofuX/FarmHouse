import test from "node:test";
import assert from "node:assert/strict";
import {
  abnormalSoakBatches,
  accountTotals,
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
import { DEMO_SUPPLIERS, SEED_SKUS } from "./data/seed";
import {
  DECEMBER_DEMO_INVOICES,
  matchOcrLinesToLiveSkus,
  resolveUnitForNewSku,
} from "./data/december-invoices";
import {
  escapeCsvCell,
  filterAndSortSkus,
  serializeSkusToCsv,
} from "./inventory-csv";
import {
  CATEGORIES,
  CORE_STOCK_CATEGORIES,
  createIntakeRequestSchema,
  newSkuInputSchema,
  updateSkuRequestSchema,
} from "./schemas";
import type { Sku, SoakBatch, StockCount } from "./schemas";

const sampleSkus: Sku[] = [
  {
    id: "sku-005",
    itemCode: "A05",
    name: "南非乾鮑 20頭",
    category: "鮑魚",
    typeNameEn: "Abalone",
    summaryType: "AB",
    accountId: "50021",
    accountDescription: "Cost of Sales - Dried Seafood",
    unit: "斤",
    unitPrice: 6800,
    theoreticalQty: 12.5,
    minQty: 8.0,
    yieldStd: 2.2,
    headCount: 20,
  },
  {
    id: "sku-006",
    itemCode: "A06",
    name: "澳洲青邊鮑 30頭",
    category: "鮑魚",
    typeNameEn: "Abalone",
    summaryType: "AB",
    accountId: "50021",
    accountDescription: "Cost of Sales - Dried Seafood",
    unit: "斤",
    unitPrice: 5520,
    theoreticalQty: 4.2,
    minQty: 5.0,
    yieldStd: 2.1,
    headCount: 30,
  },
  {
    id: "sku-018",
    itemCode: "F01",
    name: "巴西鱈魚膠",
    category: "花膠",
    typeNameEn: "Fish Maw",
    summaryType: "FM",
    accountId: "50021",
    accountDescription: "Cost of Sales - Dried Seafood",
    unit: "斤",
    unitPrice: 3800,
    theoreticalQty: 6.8,
    minQty: 5.0,
    yieldStd: 4.0,
  },
  {
    id: "sku-024",
    itemCode: "SC01",
    name: "澳洲禿參",
    category: "海參",
    typeNameEn: "Sea Cucumber",
    summaryType: "SC",
    accountId: "50021",
    accountDescription: "Cost of Sales - Dried Seafood",
    unit: "斤",
    unitPrice: 2850,
    theoreticalQty: 9.2,
    minQty: 6.0,
    yieldStd: 5.5,
  },
  {
    id: "sku-046",
    itemCode: "W01",
    name: "茅台酒 53度",
    category: "酒類",
    typeNameEn: "Wine",
    summaryType: "W",
    accountId: "50050",
    accountDescription: "Cost of Sales - Wine",
    unit: "樽",
    unitPrice: 2400,
    theoreticalQty: 3,
    minQty: 0,
    yieldStd: 1.0,
  },
];

test("SEED_SKUS contains all 59 real CSV items at clean zero baseline across 11 categories", () => {
  assert.equal(SEED_SKUS.length, 59);
  const cats = new Set(SEED_SKUS.map((s) => s.category));
  assert.equal(cats.size, 11);
  for (const sku of SEED_SKUS) {
    assert.equal(sku.theoreticalQty, 0);
    assert.equal(sku.unitPrice, 0);
    assert.equal(sku.minQty, 0);
    assert.ok(sku.itemCode.length > 0);
  }
});

test("stockValue computes theoreticalQty * unitPrice", () => {
  assert.equal(stockValue(sampleSkus[0]), 85000);
  assert.equal(stockValue({ theoreticalQty: 0, unitPrice: 5000 }), 0);
});

test("yieldRate and isYieldAbnormal follow 0.9x standard threshold", () => {
  const abnormalBatch: SoakBatch = {
    id: "b1",
    skuId: "sku-018",
    batchNo: "FM-1110",
    dryWeight: 1.0,
    wetWeight: 3.1,
    startedAt: "2026-11-10",
    finishedAt: "2026-11-12",
  };
  const boundaryBatch: SoakBatch = {
    id: "b2",
    skuId: "sku-018",
    batchNo: "FM-1111",
    dryWeight: 1.0,
    wetWeight: 3.6, // exactly 4.0 * 0.9 -> normal
    startedAt: "2026-11-11",
    finishedAt: "2026-11-13",
  };
  const pendingBatch: SoakBatch = {
    id: "b3",
    skuId: "sku-018",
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
  assert.equal(
    abnormalSoakBatches([abnormalBatch, boundaryBatch, pendingBatch], sampleSkus).length,
    1
  );
});

test("varianceQty and varianceValue distinguish positive and negative stock count differences", () => {
  assert.equal(varianceQty(sampleSkus[0], 12.1), -0.4);
  assert.equal(varianceValue(sampleSkus[0], 12.1), -2720);

  assert.equal(varianceQty(sampleSkus[3], 9.5), 0.3);
  assert.equal(varianceValue(sampleSkus[3], 9.5), 855);

  const count: StockCount = {
    id: "c1",
    date: "2026-11-18",
    items: [
      { skuId: "sku-005", actualQty: 12.1 },
      { skuId: "sku-024", actualQty: 9.5 },
    ],
  };
  assert.equal(totalVarianceValue(sampleSkus, count), -1865);
});

test("isLowStock detects items strictly below positive minQty and ignores zero-baseline minQty", () => {
  assert.equal(isLowStock(sampleSkus[0]), false);
  assert.equal(isLowStock(sampleSkus[1]), true);
  assert.equal(isLowStock({ theoreticalQty: 5.0, minQty: 5.0 }), false);
  assert.equal(isLowStock({ theoreticalQty: 0, minQty: 0 }), false);
  assert.deepEqual(
    lowStockSkus(sampleSkus).map((s) => s.id),
    ["sku-006"]
  );
});

test("priceChange and isPriceSpike trigger strictly above 1%", () => {
  assert.ok(Math.abs(priceChange(3880, 3800) - 0.0210526) < 0.0001);
  assert.equal(isPriceSpike(3880, 3800), true);
  assert.equal(isPriceSpike(3838, 3800), false); // exactly +1.0%
  assert.equal(isPriceSpike(3700, 3800), false);
  assert.equal(priceChange(100, 0), 0);
});

test("categoryTotals (11 core categories by default, 15 total supported) and accountTotals (14 P&L GL accounts) aggregate consistently", () => {
  const totals = categoryTotals(sampleSkus);
  assert.equal(totals.length, CORE_STOCK_CATEGORIES.length);
  assert.equal(totals.length, 11);
  assert.equal(CATEGORIES.length, 15);
  const sumByCat = totals.reduce((acc, row) => acc + row.value, 0);
  assert.equal(sumByCat, totalStockValue(sampleSkus));

  const acctTotals = accountTotals(sampleSkus);
  assert.equal(acctTotals.length, 14);
  assert.equal(acctTotals[0].accountId, "52000");
  assert.equal(acctTotals[acctTotals.length - 1].accountId, "53000");
  assert.equal(
    acctTotals.find((a) => a.accountId === "50010")?.description,
    "COGS - Vegetable 蔬菜採購"
  );
  assert.equal(
    acctTotals.find((a) => a.accountId === "55050")?.description,
    "COGS - Commission-Platform Sales平台?"
  );
  const sumByAcct = acctTotals.reduce((acc, row) => acc + row.value, 0);
  assert.equal(sumByAcct, totalStockValue(sampleSkus));
  assert.equal(acctTotals.find((a) => a.accountId === "50050")?.value, 7200);
});

test("HKD and weight formatting preserve whole dollars, 2-decimal fractional HKD, and explicit signs", () => {
  assert.match(formatHKD(85000), /85,000$/);
  assert.match(formatHKD(901), /901$/);
  assert.match(formatHKD(57.2), /57\.20$/);
  assert.match(formatHKD(6.6), /6\.60$/);
  assert.match(formatSignedHKD(855), /^\+.*855$/);
  assert.match(formatSignedHKD(-2720), /^-.*2,720$/);
  assert.match(formatSignedHKD(57.2), /^\+.*57\.20$/);
  assert.equal(formatWeight(12.5), "12.5");
  assert.equal(formatWeight(5), "5.0");
  assert.equal(formatWeight(0.25), "0.25");
  assert.equal(formatSignedWeight(0.25), "+0.25");
  assert.equal(formatSignedWeight(-0.25), "-0.25");
  assert.equal(formatSignedWeight(-0.4), "-0.4");
  assert.equal(formatSignedWeight(0.001), "0.0");
});

test("DEMO_SUPPLIERS and DECEMBER_DEMO_INVOICES reflect the 5 real December 2026 suppliers and 14 lines", () => {
  assert.deepEqual(DEMO_SUPPLIERS, [
    "偉達行貿易有限公司",
    "新記糧油有限公司",
    "錦興粉麵廠",
    "香港坤泰雞鴨",
    "多寶鮮魚",
    "店內廚房內部調撥",
  ]);
  assert.equal(DECEMBER_DEMO_INVOICES.length, 5);
  const totalLines = DECEMBER_DEMO_INVOICES.reduce(
    (sum, inv) => sum + inv.lineCount,
    0
  );
  assert.equal(totalLines, 14);

  const waiDa = DECEMBER_DEMO_INVOICES.find((i) => i.invoiceNo === "88241")!;
  assert.equal(waiDa.statedTotal, 901);
  assert.equal(waiDa.computedTotal, 901);
  assert.equal(waiDa.hasMathDiscrepancy, false);

  const sunKee = DECEMBER_DEMO_INVOICES.find((i) => i.invoiceNo === "C0225736")!;
  assert.equal(sunKee.department, "點心 (Dim Sum)");
  assert.equal(sunKee.statedTotal, 821);

  const kamHing = DECEMBER_DEMO_INVOICES.find((i) => i.invoiceNo === "2612000044")!;
  assert.equal(kamHing.statedTotal, 57.2);
  assert.equal(kamHing.computedTotal, 57.2);
  assert.equal(kamHing.payload.lines[0].supplierSku, "AHF1-1");
  assert.equal(kamHing.payload.lines[0].unitPrice, 6.6);
  assert.equal(kamHing.payload.lines[1].unitPrice, 24.2);

  const kwanTai = DECEMBER_DEMO_INVOICES.find((i) => i.invoiceNo === "286263")!;
  assert.equal(kwanTai.hasUnpricedMonthly, true);
  assert.equal(kwanTai.statedTotal, null);
  assert.equal(kwanTai.payload.lines[0].pricingStatus, "unpriced_monthly");
  assert.equal(kwanTai.payload.lines[0].unitPrice, null);

  const toPo = DECEMBER_DEMO_INVOICES.find((i) => i.invoiceNo === "07424")!;
  assert.equal(toPo.statedTotal, 860);
  assert.equal(toPo.computedTotal, 856);
  assert.equal(toPo.hasMathDiscrepancy, true);
  assert.equal(toPo.payload.checks.lineMathOk, false);
  assert.equal(toPo.payload.checks.sumMatchesTotal, false);
  assert.equal(toPo.payload.lines[1].rawName, "烏頭");
  assert.equal(toPo.payload.lines[1].lineMathOk, false);

  // matchOcrLinesToLiveSkus binds by supplierSku (itemCode) or exact item name
  const createdSkus: Sku[] = [
    {
      id: "sku-dec-1",
      itemCode: "AHF1-1",
      name: "炒河粉",
      category: "糧油雜貨",
      typeNameEn: "Grocery",
      summaryType: "GRO",
      accountId: "50020",
      accountDescription: "COGS - Grocery 雜貨採購",
      unit: "斤",
      unitPrice: 6.6,
      theoreticalQty: 5,
      minQty: 0,
      yieldStd: 1,
    },
  ];
  const matched = matchOcrLinesToLiveSkus(kamHing.payload, createdSkus);
  assert.equal(matched.lines[0].skuId, "sku-dec-1");
  assert.equal(matched.lines[1].skuId, null);
  assert.equal(resolveUnitForNewSku("40磅", "消耗品"), "40磅");
  assert.equal(resolveUnitForNewSku("打裝", "消耗品"), "打裝");
  assert.equal(resolveUnitForNewSku("箱", "點心原料"), "箱");
});

test("inventory-csv filters, sorts, and prevents CSV formula injection", () => {
  const wineOnly = filterAndSortSkus(sampleSkus, {
    search: "茅台",
    accountId: "50050",
    category: "all",
    status: "all",
    sortField: "itemCode",
    sortDir: "asc",
  });
  assert.equal(wineOnly.length, 1);
  assert.equal(wineOnly[0].id, "sku-046");

  const lowOnly = filterAndSortSkus(sampleSkus, {
    search: "",
    accountId: "all",
    category: "all",
    status: "low_stock",
    sortField: "totalValue",
    sortDir: "desc",
  });
  assert.deepEqual(
    lowOnly.map((s) => s.id),
    ["sku-006"]
  );

  // Formula injection protection
  assert.equal(escapeCsvCell("=SUM(A1:A5)"), "'=SUM(A1:A5)");
  assert.equal(escapeCsvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  assert.equal(escapeCsvCell("-1+1"), "'-1+1");
  assert.equal(escapeCsvCell("@evil"), "'@evil");
  assert.equal(escapeCsvCell('鮑魚, "特級"'), '"鮑魚, ""特級"""');

  const csv = serializeSkusToCsv([sampleSkus[0]]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(
    csv.includes(
      "Item ID,種類名稱,Type Name,Summary Type種類,Account ID,Account Description,Item Description,Unit,Qty on Hand,Unit Price,Total Amount"
    )
  );
  assert.ok(
    csv.includes(
      "A05,鮑魚,Abalone,AB,50021,Cost of Sales - Dried Seafood,南非乾鮑 20頭,斤,12.5,6800,85000"
    )
  );
});

test("Zod schemas validate intake, new SKU, and inline updateSku payloads", () => {
  const valid = createIntakeRequestSchema.safeParse({
    supplier: "永利海味",
    invoiceNo: "INV-001",
    date: "2026-11-19",
    source: "ocr",
    lines: [
      {
        rawName: "南非乾鮑 20頭",
        skuId: "sku-005",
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
    name: "飛天茅台 500ml",
    category: "酒類",
    unit: "樽",
    minQty: 2,
    yieldStd: 1,
  });
  assert.equal(validNewSku.success, true);

  const validPatch = updateSkuRequestSchema.safeParse({
    theoreticalQty: 8.5,
    unitPrice: 2600,
    minQty: 2,
    unit: "樽",
  });
  assert.equal(validPatch.success, true);

  const emptyPatch = updateSkuRequestSchema.safeParse({});
  assert.equal(emptyPatch.success, false);
});
