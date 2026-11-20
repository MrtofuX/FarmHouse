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

export const ocrLineSchema = z.object({
  rawName: z.string().trim().min(1, "品名不可為空"),
  skuId: z.string().trim().min(1).nullable(),
  qty: z.number().finite().positive("數量必須大於 0"),
  unit: z.string().trim().min(1).default("斤"),
  unitPrice: z.number().finite().nonnegative("單價不可為負數"),
  confidence: z.number().finite().min(0).max(1),
});

export const ocrResponseSchema = z.object({
  supplier: z.string().trim().min(1).default("未知供應商"),
  invoiceNo: z.string().trim().nullable().optional().transform((v) => v ?? null),
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  lines: z.array(ocrLineSchema).min(1, "未能識別任何入貨項目"),
  total: z.number().finite().nonnegative(),
});

export type OcrResponse = z.infer<typeof ocrResponseSchema>;

export const newSkuInputSchema = z.object({
  name: z.string().trim().min(1, "請輸入品項名稱"),
  category: categorySchema,
  unit: unitSchema,
  minQty: z.number().finite().nonnegative("安全存量不可為負數"),
  yieldStd: z.number().finite().positive("標準出成率必須大於 0"),
  headCount: z.number().int().positive().optional(),
});

export type NewSkuInput = z.infer<typeof newSkuInputSchema>;

export const manualIntakeLineSchema = z.object({
  skuId: z.string().trim().min(1),
  rawName: z.string().trim().min(1),
  category: categorySchema,
  unit: unitSchema,
  qty: z.number().finite().positive("入貨數量必須大於 0"),
  unitPrice: z.number().finite().positive("單價必須大於 0"),
});

export const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(4000),
});

export const chatRequestSchema = z.object({
  messages: z.array(chatMessageSchema).min(1).max(30),
  context: z.object({
    skus: z.array(z.any()),
    soaks: z.array(z.any()),
    counts: z.array(z.any()),
    monthlyUsage: z.array(z.any()).optional(),
  }),
});
