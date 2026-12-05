import { z } from "zod";

export const CATEGORIES = ["鮑魚", "海參", "魚翅", "花膠"] as const;
export type Category = (typeof CATEGORIES)[number];

export const UNITS = ["斤", "兩", "隻", "克"] as const;
export type Unit = (typeof UNITS)[number];

export interface Sku {
  id: string;
  name: string;
  category: Category;
  unit: Unit;
  unitPrice: number; // HKD / unit (latest intake price)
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
export const unitSchema = z.enum(UNITS);

export const newSkuInputSchema = z.object({
  name: z.string().trim().min(1, "請輸入品項名稱"),
  category: categorySchema,
  unit: unitSchema,
  minQty: z.number().finite().nonnegative("安全存量不可為負數"),
  yieldStd: z.number().finite().positive("標準出成率必須大於 0"),
  headCount: z.number().int().positive().optional(),
});

export type NewSkuInput = z.infer<typeof newSkuInputSchema>;

export const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(4000),
});

export const chatRequestSchema = z.object({
  messages: z.array(chatMessageSchema).min(1).max(30),
});

/* -------------------------------------------------------------------------- */
/* B1 Upgraded Contracts (Aligned with prompts/ocr.md & prompts/chat.md)      */
/* -------------------------------------------------------------------------- */

export interface InventoryState {
  version: number;
  updatedAt: string;
  skus: Sku[];
  intakes: Intake[];
  soaks: SoakBatch[];
  counts: StockCount[];
  monthlyUsage: MonthlyUsagePoint[];
  suppliers: string[];
}

export const OCR_CATEGORIES = [
  "abalone",
  "sea_cucumber",
  "shark_fin",
  "fish_maw",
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

export interface OcrReviewLine {
  line: number;
  skuId: string | null;
  matchConfidence: number;
  rawName: string;
  normalizedName: string;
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
  isInvoice: boolean;
  supplier: string;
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
/* Backend Inventory CRUD Request Schemas (Ready for B2)                      */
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



