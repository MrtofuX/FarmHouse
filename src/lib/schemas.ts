import { z } from "zod";

export const CORE_STOCK_CATEGORIES = [
  "燕窩",
  "鮑魚",
  "魚翅",
  "花膠",
  "海參",
  "石斛",
  "海味",
  "海鮮",
  "茶葉",
  "酒類",
  "臘味",
] as const;
export type CoreStockCategory = (typeof CORE_STOCK_CATEGORIES)[number];

export const OPERATIONAL_CATEGORIES = [
  "肉類禽畜",
  "糧油雜貨",
  "點心原料",
  "消耗品",
] as const;

export const CATEGORIES = [
  ...CORE_STOCK_CATEGORIES,
  ...OPERATIONAL_CATEGORIES,
] as const;
export type Category = (typeof CATEGORIES)[number];

export const ACCOUNT_IDS = [
  "52000",
  "50000",
  "50010",
  "50015",
  "50020",
  "50021",
  "50022",
  "50050",
  "50150",
  "50550",
  "55050",
  "50200",
  "80110",
  "53000",
] as const;
export type AccountId = (typeof ACCOUNT_IDS)[number];

export const UNITS = [
  "斤",
  "兩",
  "隻",
  "克",
  "罐",
  "樽",
  "條",
  "盒",
  "包",
  "箱",
  "打裝",
  "40磅",
] as const;
export type Unit = (typeof UNITS)[number];

export interface CategoryMeta {
  category: Category;
  typeNameEn: string;
  summaryType: string;
  accountId: AccountId;
  accountDescription: string;
  soakable: boolean;
  defaultUnit: Unit;
  defaultYieldStd: number;
  batchPrefix: string;
}

export const ACCOUNT_LABELS: Record<
  AccountId,
  { shortLabel: string; description: string }
> = {
  "52000": {
    shortLabel: "52000 期初存貨 - PNL",
    description: "Opening Stock - PNL",
  },
  "50000": {
    shortLabel: "50000 肉類採購",
    description: "COGS - Meat 肉類採購",
  },
  "50010": {
    shortLabel: "50010 蔬菜採購",
    description: "COGS - Vegetable 蔬菜採購",
  },
  "50015": {
    shortLabel: "50015 凍貨採購",
    description: "COGS - Frozen Food 凍貨採購",
  },
  "50020": {
    shortLabel: "50020 雜貨採購",
    description: "COGS - Grocery 雜貨採購",
  },
  "50021": {
    shortLabel: "50021 海味乾貨",
    description: "Grocery dry seafood (海味)",
  },
  "50022": {
    shortLabel: "50022 海鮮採購",
    description: "COGS - Seafood 海鮮採購",
  },
  "50050": {
    shortLabel: "50050 飲品茶酒",
    description: "COGS - Beverage 飲品採購",
  },
  "50150": {
    shortLabel: "50150 雪榚採購",
    description: "COGS - Ice Cream 雪榚採購",
  },
  "50550": {
    shortLabel: "50550 折扣收入",
    description: "COGS - Discount Rec'd折扣收入",
  },
  "55050": {
    shortLabel: "55050 平台?",
    description: "COGS - Commission-Platform Sales平台?",
  },
  "50200": {
    shortLabel: "50200 點心",
    description: "COGS-Dim Sum 點心",
  },
  "80110": {
    shortLabel: "80110 消耗品費用",
    description: "Consumable Exp  消耗品費用",
  },
  "53000": {
    shortLabel: "53000 期末存貨 - PNL",
    description: "Closing Stock - PNL",
  },
};

export const CATEGORY_META: Record<Category, CategoryMeta> = {
  燕窩: {
    category: "燕窩",
    typeNameEn: "Edible bird's nest",
    summaryType: "EBN",
    accountId: "50021",
    accountDescription: ACCOUNT_LABELS["50021"].description,
    soakable: true,
    defaultUnit: "兩",
    defaultYieldStd: 6.0,
    batchPrefix: "BN",
  },
  鮑魚: {
    category: "鮑魚",
    typeNameEn: "Abalone",
    summaryType: "ABL",
    accountId: "50021",
    accountDescription: ACCOUNT_LABELS["50021"].description,
    soakable: true,
    defaultUnit: "斤",
    defaultYieldStd: 2.2,
    batchPrefix: "AB",
  },
  魚翅: {
    category: "魚翅",
    typeNameEn: "Shark Fin",
    summaryType: "SF",
    accountId: "50021",
    accountDescription: ACCOUNT_LABELS["50021"].description,
    soakable: true,
    defaultUnit: "斤",
    defaultYieldStd: 3.5,
    batchPrefix: "FN",
  },
  花膠: {
    category: "花膠",
    typeNameEn: "Dried fish maw",
    summaryType: "DFM",
    accountId: "50021",
    accountDescription: ACCOUNT_LABELS["50021"].description,
    soakable: true,
    defaultUnit: "斤",
    defaultYieldStd: 3.5,
    batchPrefix: "FM",
  },
  海參: {
    category: "海參",
    typeNameEn: "Dried sea cucumber",
    summaryType: "DSC",
    accountId: "50021",
    accountDescription: ACCOUNT_LABELS["50021"].description,
    soakable: true,
    defaultUnit: "斤",
    defaultYieldStd: 5.5,
    batchPrefix: "SC",
  },
  石斛: {
    category: "石斛",
    typeNameEn: "Shi Hu",
    summaryType: "SH",
    accountId: "50021",
    accountDescription: ACCOUNT_LABELS["50021"].description,
    soakable: true,
    defaultUnit: "斤",
    defaultYieldStd: 1.0,
    batchPrefix: "SH",
  },
  海味: {
    category: "海味",
    typeNameEn: "Dry sea food",
    summaryType: "DSF",
    accountId: "50021",
    accountDescription: ACCOUNT_LABELS["50021"].description,
    soakable: true,
    defaultUnit: "斤",
    defaultYieldStd: 1.5,
    batchPrefix: "DS",
  },
  海鮮: {
    category: "海鮮",
    typeNameEn: "Seafood",
    summaryType: "SF",
    accountId: "50022",
    accountDescription: ACCOUNT_LABELS["50022"].description,
    soakable: false,
    defaultUnit: "斤",
    defaultYieldStd: 1.0,
    batchPrefix: "SF",
  },
  茶葉: {
    category: "茶葉",
    typeNameEn: "Tea",
    summaryType: "TEA",
    accountId: "50050",
    accountDescription: ACCOUNT_LABELS["50050"].description,
    soakable: false,
    defaultUnit: "斤",
    defaultYieldStd: 1.0,
    batchPrefix: "TE",
  },
  酒類: {
    category: "酒類",
    typeNameEn: "Wine",
    summaryType: "WIN",
    accountId: "50050",
    accountDescription: ACCOUNT_LABELS["50050"].description,
    soakable: false,
    defaultUnit: "樽",
    defaultYieldStd: 1.0,
    batchPrefix: "WN",
  },
  臘味: {
    category: "臘味",
    typeNameEn: "Cured meat",
    summaryType: "CM",
    accountId: "50021",
    accountDescription: ACCOUNT_LABELS["50021"].description,
    soakable: false,
    defaultUnit: "包",
    defaultYieldStd: 1.0,
    batchPrefix: "CM",
  },
  肉類禽畜: {
    category: "肉類禽畜",
    typeNameEn: "Poultry & Meat",
    summaryType: "MT",
    accountId: "50000",
    accountDescription: ACCOUNT_LABELS["50000"].description,
    soakable: false,
    defaultUnit: "隻",
    defaultYieldStd: 1.0,
    batchPrefix: "MT",
  },
  糧油雜貨: {
    category: "糧油雜貨",
    typeNameEn: "Dry Goods & Noodles",
    summaryType: "GR",
    accountId: "50020",
    accountDescription: ACCOUNT_LABELS["50020"].description,
    soakable: false,
    defaultUnit: "包",
    defaultYieldStd: 1.0,
    batchPrefix: "GR",
  },
  點心原料: {
    category: "點心原料",
    typeNameEn: "Dim Sum Supplies",
    summaryType: "DS",
    accountId: "50200",
    accountDescription: ACCOUNT_LABELS["50200"].description,
    soakable: false,
    defaultUnit: "包",
    defaultYieldStd: 1.0,
    batchPrefix: "DM",
  },
  消耗品: {
    category: "消耗品",
    typeNameEn: "Cleaning & Kitchen Supplies",
    summaryType: "CS",
    accountId: "80110",
    accountDescription: ACCOUNT_LABELS["80110"].description,
    soakable: false,
    defaultUnit: "40磅",
    defaultYieldStd: 1.0,
    batchPrefix: "CS",
  },
};

export const ACCOUNT_CATEGORY_GROUPS: {
  accountId: AccountId;
  shortLabel: string;
  description: string;
  categories: Category[];
}[] = ACCOUNT_IDS.map((accountId) => ({
  accountId,
  shortLabel: ACCOUNT_LABELS[accountId].shortLabel,
  description: ACCOUNT_LABELS[accountId].description,
  categories: CATEGORIES.filter((cat) => CATEGORY_META[cat].accountId === accountId),
})).filter((group) => group.categories.length > 0);

export const SOAKABLE_CATEGORIES: readonly Category[] = CATEGORIES.filter(
  (cat) => CATEGORY_META[cat].soakable
);

export interface Sku {
  id: string;
  itemCode: string; // Accounting Item ID from CSV
  name: string;
  category: Category;
  typeNameEn: string;
  summaryType: string;
  accountId: AccountId;
  accountDescription: string;
  unit: Unit;
  unitPrice: number; // HKD / unit
  theoreticalQty: number;
  minQty: number;
  yieldStd: number; // Standard soaking yield multiplier
  headCount?: number;
}

export interface IntakeLine {
  skuId: string | null;
  rawName: string;
  qty: number;
  unit: string;
  unitPrice: number;
  confidence: number; // 0..1
}

export interface Intake {
  id: string;
  supplier: string;
  invoiceNo?: string;
  date: string; // ISO YYYY-MM-DD
  source: "ocr" | "manual";
  lines: IntakeLine[];
  total: number;
}

export interface SoakBatch {
  id: string;
  skuId: string;
  batchNo: string;
  dryWeight: number;
  wetWeight: number | null;
  startedAt: string; // ISO YYYY-MM-DD
  finishedAt?: string;
}

export interface StockCountItem {
  skuId: string;
  actualQty: number;
}

export interface StockCount {
  id: string;
  date: string;
  items: StockCountItem[];
}

export interface MonthlyUsagePoint {
  month: string; // e.g. "6月"
  cost: number; // HKD
  mawCost: number; // HKD (for breakdown reference)
}

/* -------------------------------------------------------------------------- */
/* Zod Schemas for Runtime & API Boundary Validation                          */
/* -------------------------------------------------------------------------- */

export const categorySchema = z.enum(CATEGORIES);
export const accountIdSchema = z.enum(ACCOUNT_IDS);
export const unitSchema = z.enum(UNITS);

export const newSkuInputSchema = z.object({
  itemCode: z.string().trim().max(64).optional(),
  name: z.string().trim().min(1, "請輸入品項名稱").max(160),
  category: categorySchema,
  unit: unitSchema,
  minQty: z.number().finite().nonnegative("安全存量不可為負數"),
  yieldStd: z.number().finite().positive("標準出成率必須大於 0").default(1),
  headCount: z.number().int().positive().optional(),
});

export type NewSkuInput = z.infer<typeof newSkuInputSchema>;

export const updateSkuRequestSchema = z
  .object({
    itemCode: z.string().trim().min(1, "貨品編號不可為空").max(64).optional(),
    name: z.string().trim().min(1, "品項名稱不可為空").max(160).optional(),
    category: categorySchema.optional(),
    unit: unitSchema.optional(),
    unitPrice: z.number().finite().nonnegative("單價不可為負數").optional(),
    theoreticalQty: z.number().finite().nonnegative("現存數量不可為負數").optional(),
    minQty: z.number().finite().nonnegative("安全存量不可為負數").optional(),
    yieldStd: z.number().finite().positive("標準出成率必須大於 0").optional(),
    headCount: z.number().int().positive().nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "請至少修改一個欄位",
  });

export type UpdateSkuRequest = z.infer<typeof updateSkuRequestSchema>;

export const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(4000),
});

export const chatRequestSchema = z.object({
  messages: z.array(chatMessageSchema).min(1).max(30),
});

/* -------------------------------------------------------------------------- */
/* Inventory State & OCR Contracts                                            */
/* -------------------------------------------------------------------------- */

export interface InventoryState {
  version: number;
  updatedAt: string;
  storage?: "postgres" | "memory-seed";
  skus: Sku[];
  intakes: Intake[];
  soaks: SoakBatch[];
  counts: StockCount[];
  monthlyUsage: MonthlyUsagePoint[];
  suppliers: string[];
}

export const OCR_CATEGORIES = [
  "bird_nest",
  "abalone",
  "shark_fin",
  "fish_maw",
  "sea_cucumber",
  "shihu",
  "dried_seafood",
  "seafood",
  "tea",
  "wine",
  "cured_meat",
  "other",
] as const;
export type OcrCategory = (typeof OCR_CATEGORIES)[number];

const confidenceScoreSchema = z.number().finite().min(0).max(1);

function isValidIsoDate(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

const nullableIsoDateSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine((v) => v === null || isValidIsoDate(v), {
    message: "日期必須為有效 YYYY-MM-DD 格式或 null",
  });

const nullableTrimmedStringSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null));

export const ocrRawItemConfidenceSchema = z.object({
  name: confidenceScoreSchema,
  qty: confidenceScoreSchema,
  unit_price: confidenceScoreSchema,
  subtotal: confidenceScoreSchema,
});

export const ocrRawItemSchema = z.object({
  line: z.number().int().positive(),
  name_raw: z.string().trim().min(1, "原文品名不可為空"),
  name_normalized: z.string().trim().min(1, "標準化品名不可為空"),
  category: z.enum(OCR_CATEGORIES),
  spec: nullableTrimmedStringSchema,
  qty: z.number().finite().positive().nullable(),
  unit: nullableTrimmedStringSchema,
  unit_price: z.number().finite().nonnegative().nullable(),
  subtotal: z.number().finite().nonnegative().nullable(),
  confidence: ocrRawItemConfidenceSchema,
});

export type OcrRawItem = z.infer<typeof ocrRawItemSchema>;

export const ocrRawOutputSchema = z.object({
  is_invoice: z.boolean(),
  supplier: z.object({
    value: nullableTrimmedStringSchema,
    confidence: confidenceScoreSchema,
  }),
  invoice_no: z.object({
    value: nullableTrimmedStringSchema,
    confidence: confidenceScoreSchema,
  }),
  date: z.object({
    value: nullableIsoDateSchema,
    confidence: confidenceScoreSchema,
  }),
  items: z.array(ocrRawItemSchema),
  total: z.object({
    value: z.number().finite().nonnegative().nullable(),
    confidence: confidenceScoreSchema,
  }),
  checks: z.object({
    line_math_ok: z.boolean(),
    sum_matches_total: z.boolean(),
  }),
  warnings: z.array(z.string().trim()).default([]),
});

export type OcrRawOutput = z.infer<typeof ocrRawOutputSchema>;

export type PricingStatus = "priced" | "unpriced_monthly";

export interface OcrReviewLine {
  line: number;
  skuId: string | null;
  matchConfidence: number;
  rawName: string;
  normalizedName: string;
  itemNameEn?: string | null;
  supplierSku?: string | null;
  department?: string | null;
  packSpec?: string | null;
  pricingStatus?: PricingStatus;
  suggestedCategory?: Category;
  category: Category | null;
  spec: string | null;
  rawQty: number | null;
  rawUnit: string | null;
  rawUnitPrice: number | null;
  rawSubtotal: number | null;
  qty: number | null;
  unit: string;
  unitPrice: number | null;
  subtotal: number | null;
  unitConverted: boolean;
  conversionWarning: string | null;
  fieldConfidence: {
    name: number;
    qty: number;
    unitPrice: number;
    subtotal: number;
  };
  confidence: number;
  previousUnitPrice: number | null;
  priceDiffRatio: number | null;
  isPriceSpike: boolean;
  lineMathOk: boolean;
}

export interface OcrReviewPayload {
  demoId?: string;
  isInvoice: boolean;
  supplier: string;
  supplierNameEn?: string | null;
  supplierConfidence: number;
  invoiceNo: string | null;
  invoiceNoConfidence: number;
  date: string | null;
  dateConfidence: number;
  lines: OcrReviewLine[];
  total: number | null;
  totalConfidence: number;
  computedTotal: number;
  checks: {
    lineMathOk: boolean;
    sumMatchesTotal: boolean;
  };
  warnings: string[];
}

/* -------------------------------------------------------------------------- */
/* Dynamic <chart> Block Schema (Aligned with prompts/chat.md)                */
/* -------------------------------------------------------------------------- */

export const chatChartSeriesSchema = z.object({
  name: z.string().trim().min(1),
  data: z.array(z.number().finite()).min(1),
});

export const chatChartSchema = z
  .object({
    type: z.enum(["bar", "line"]),
    title: z.string().trim().min(1),
    x: z.array(z.string().trim().min(1)).min(1),
    series: z.array(chatChartSeriesSchema).min(1).max(4),
  })
  .refine(
    (chart) => chart.series.every((s) => s.data.length === chart.x.length),
    { message: "圖表每個 series 的數據點數量必須與 x 軸一致" }
  );

export type ChatChart = z.infer<typeof chatChartSchema>;

/* -------------------------------------------------------------------------- */
/* Backend Inventory CRUD Request Schemas                                     */
/* -------------------------------------------------------------------------- */

export const createSkuRequestSchema = newSkuInputSchema.extend({
  unitPrice: z.number().finite().nonnegative("單價不可為負數"),
  initialQty: z.number().finite().nonnegative("初始庫存不可為負數").default(0),
});

export type CreateSkuRequest = z.infer<typeof createSkuRequestSchema>;

export const createIntakeLineRequestSchema = z.object({
  skuId: z.string().trim().min(1, "必須對應系統品項"),
  rawName: z.string().trim().min(1, "品名不可為空"),
  qty: z.number().finite().positive("數量必須大於 0"),
  unit: z.string().trim().min(1),
  unitPrice: z.number().finite().nonnegative("單價不可為負數"),
  confidence: confidenceScoreSchema.default(1),
  skuSnapshot: createSkuRequestSchema.optional(),
});

export const createIntakeRequestSchema = z.object({
  supplier: z.string().trim().min(1).default("未知供應商"),
  invoiceNo: z.string().trim().optional(),
  date: z
    .string()
    .trim()
    .refine(isValidIsoDate, { message: "入貨日期必須為 YYYY-MM-DD 格式" })
    .optional(),
  source: z.enum(["ocr", "manual"]),
  lines: z.array(createIntakeLineRequestSchema).min(1, "至少需要一項入貨明細"),
});

export type CreateIntakeRequest = z.infer<typeof createIntakeRequestSchema>;

export const startSoakRequestSchema = z.object({
  skuId: z.string().trim().min(1, "必須選擇浸發品項"),
  dryWeight: z.number().finite().positive("乾重必須大於 0"),
});

export const finishSoakRequestSchema = z.object({
  wetWeight: z.number().finite().positive("發後重量必須大於 0"),
});

export const submitStockCountRequestSchema = z.object({
  date: z
    .string()
    .trim()
    .refine(isValidIsoDate, { message: "盤點日期必須為 YYYY-MM-DD 格式" })
    .optional(),
  syncTheoretical: z.boolean().optional().default(false),
  items: z
    .array(
      z.object({
        skuId: z.string().trim().min(1),
        actualQty: z.number().finite().nonnegative("實盤數量不可為負數"),
      })
    )
    .min(1, "盤點明細不可為空"),
});

/* -------------------------------------------------------------------------- */
/* Staff Authentication & Role Schemas                                        */
/* -------------------------------------------------------------------------- */

export const STAFF_ROLES = ["manager", "staff"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export interface AuthUser {
  username: string;
  name: string;
  role: StaffRole;
}

export const loginRequestSchema = z.object({
  username: z.string().trim().min(1, "請輸入用戶名稱").max(64),
  password: z.string().min(1, "請輸入密碼").max(128),
});

export const claimDemoCredentialsSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, "用戶名稱最少需要 2 個字元")
    .max(64, "用戶名稱不可超過 64 個字元"),
  password: z
    .string()
    .min(6, "密碼最少需要 6 個字元")
    .max(128, "密碼不可超過 128 個字元"),
});
