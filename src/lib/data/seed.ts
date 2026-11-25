import type { Intake, MonthlyUsagePoint, Sku, SoakBatch, StockCount } from "../schemas.js";

/**
 * 農圃飯店 FARM HOUSE RESTAURANT — 示範數據（假設值）
 * 所有價錢、庫存量、安全存量及標準出成率均為會議示範假設值，正式上線前需由客戶核實替換。
 */

export const DEMO_SUPPLIERS: string[] = [
  "永利海味批發（示範）",
  "同興參茸海味（示範）",
  "裕豐南北行（示範）",
  "店內廚房內部調撥",
];

export const SEED_SKUS: Sku[] = [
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
    id: "abalone-jp-15",
    name: "日本網鮑 15頭",
    category: "鮑魚",
    unit: "斤",
    unitPrice: 14200,
    theoreticalQty: 4.2,
    minQty: 4.0,
    yieldStd: 2.3,
    headCount: 15,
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
    id: "sc-jp-kanto",
    name: "日本關東遼參",
    category: "海參",
    unit: "斤",
    unitPrice: 9800,
    theoreticalQty: 4.8,
    minQty: 4.0,
    yieldStd: 6.0,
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
  {
    id: "sc-pig-po",
    name: "非洲豬婆參",
    category: "海參",
    unit: "斤",
    unitPrice: 2150,
    theoreticalQty: 3.4,
    minQty: 4.0,
    yieldStd: 4.8,
  },
  {
    id: "fin-tianjiu",
    name: "天九翅（乾）",
    category: "魚翅",
    unit: "斤",
    unitPrice: 8400,
    theoreticalQty: 5.6,
    minQty: 4.0,
    yieldStd: 3.2,
  },
  {
    id: "fin-gou",
    name: "金山勾翅",
    category: "魚翅",
    unit: "斤",
    unitPrice: 5900,
    theoreticalQty: 7.4,
    minQty: 5.0,
    yieldStd: 3.0,
  },
  {
    id: "fin-ya",
    name: "牙揀翅",
    category: "魚翅",
    unit: "斤",
    unitPrice: 4100,
    theoreticalQty: 6.2,
    minQty: 5.0,
    yieldStd: 2.8,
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
    id: "maw-india-18",
    name: "印度白花膠 18頭",
    category: "花膠",
    unit: "斤",
    unitPrice: 7200,
    theoreticalQty: 3.6,
    minQty: 3.0,
    yieldStd: 4.2,
  },
  {
    id: "maw-africa-min",
    name: "非洲鰵魚膠",
    category: "花膠",
    unit: "斤",
    unitPrice: 4600,
    theoreticalQty: 5.2,
    minQty: 4.0,
    yieldStd: 3.8,
  },
];

export const SEED_SOAKS: SoakBatch[] = [
  {
    id: "soak-fm-1110",
    skuId: "maw-brazil-cod",
    batchNo: "FM-1110",
    dryWeight: 1.0,
    wetWeight: 3.1,
    startedAt: "2026-11-10",
    finishedAt: "2026-11-12",
  },
  {
    id: "soak-sc-1112",
    skuId: "sc-jp-kanto",
    batchNo: "SC-1112",
    dryWeight: 0.8,
    wetWeight: null,
    startedAt: "2026-11-17",
  },
  {
    id: "soak-ab-1114",
    skuId: "abalone-sa-20",
    batchNo: "AB-1114",
    dryWeight: 1.5,
    wetWeight: 3.45,
    startedAt: "2026-11-14",
    finishedAt: "2026-11-16",
  },
  {
    id: "soak-sc-1115",
    skuId: "sc-au-bald",
    batchNo: "SC-1115",
    dryWeight: 1.2,
    wetWeight: 6.72,
    startedAt: "2026-11-15",
    finishedAt: "2026-11-18",
  },
  {
    id: "soak-fm-1118",
    skuId: "maw-india-18",
    batchNo: "FM-1118",
    dryWeight: 0.6,
    wetWeight: null,
    startedAt: "2026-11-18",
  },
];

export const SEED_COUNTS: StockCount[] = [
  {
    id: "count-2026-11-18",
    date: "2026-11-18",
    items: [
      { skuId: "abalone-sa-20", actualQty: 12.1 }, // -0.4斤 = -2,720
      { skuId: "abalone-jp-15", actualQty: 4.2 },
      { skuId: "abalone-au-30", actualQty: 4.2 },
      { skuId: "sc-jp-kanto", actualQty: 4.3 }, // -0.5斤 = -4,900
      { skuId: "sc-au-bald", actualQty: 9.5 }, // +0.3斤 = +855
      { skuId: "sc-pig-po", actualQty: 3.4 },
      { skuId: "fin-tianjiu", actualQty: 5.5 }, // -0.1斤 = -840
      { skuId: "fin-gou", actualQty: 7.4 },
      { skuId: "fin-ya", actualQty: 6.4 }, // +0.2斤 = +820
      { skuId: "maw-brazil-cod", actualQty: 6.5 }, // -0.3斤 = -1,140
      { skuId: "maw-india-18", actualQty: 3.6 },
      { skuId: "maw-africa-min", actualQty: 5.2 },
    ],
  },
];

export const SEED_INTAKES: Intake[] = [
  {
    id: "intake-2026-11-14",
    supplier: "永利海味批發（示範）",
    invoiceNo: "INV-20261114-03",
    date: "2026-11-14",
    source: "ocr",
    lines: [
      {
        skuId: "abalone-sa-20",
        rawName: "南非乾鮑 20頭",
        qty: 4.0,
        unit: "斤",
        unitPrice: 6800,
        confidence: 0.97,
      },
      {
        skuId: "maw-brazil-cod",
        rawName: "巴西鱈魚膠",
        qty: 3.0,
        unit: "斤",
        unitPrice: 3800,
        confidence: 0.94,
      },
    ],
    total: 38600,
  },
  {
    id: "intake-2026-11-16",
    supplier: "同興參茸海味（示範）",
    date: "2026-11-16",
    source: "manual",
    lines: [
      {
        skuId: "sc-jp-kanto",
        rawName: "日本關東遼參",
        qty: 2.0,
        unit: "斤",
        unitPrice: 9800,
        confidence: 1,
      },
    ],
    total: 19600,
  },
];

export const SEED_MONTHLY_USAGE: MonthlyUsagePoint[] = [
  { month: "6月", cost: 138000, mawCost: 39200 },
  { month: "7月", cost: 146500, mawCost: 41800 },
  { month: "8月", cost: 152000, mawCost: 43500 },
  { month: "9月", cost: 168400, mawCost: 48900 },
  { month: "10月", cost: 174200, mawCost: 51200 },
  { month: "11月", cost: 161800, mawCost: 46800 },
];
