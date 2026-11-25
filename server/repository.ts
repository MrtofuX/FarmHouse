import {
  isYieldAbnormal,
  round2,
  totalVarianceValue,
  yieldRate,
} from "../src/lib/calc.js";
import {
  DEMO_SUPPLIERS,
  SEED_COUNTS,
  SEED_INTAKES,
  SEED_MONTHLY_USAGE,
  SEED_SKUS,
  SEED_SOAKS,
} from "../src/lib/data/seed.js";
import { todayIsoHK } from "../src/lib/date.js";
import type {
  Category,
  CreateIntakeRequest,
  CreateSkuRequest,
  Intake,
  InventoryState,
  MonthlyUsagePoint,
  Sku,
  SoakBatch,
  StockCount,
  StockCountItem,
} from "../src/lib/schemas.js";
import { DomainNotFoundError, DomainValidationError } from "./middleware.js";

export interface FinishSoakResult {
  batch: SoakBatch;
  yieldRate: number | null;
  isAbnormal: boolean;
  version: number;
}

export interface SubmitStockCountResult {
  count: StockCount;
  totalVariance: number;
  version: number;
}

/**
 * Async repository contract isolating business routes from persistence details.
 * Swap InMemorySeedRepository for a SQL/Firestore implementation in Phase 2
 * without modifying routes, OCR/Chat pipelines, or frontend callers.
 */
export interface InventoryRepository {
  getSnapshot(): Promise<InventoryState>;
  getVersion(): Promise<number>;
  createSku(input: CreateSkuRequest): Promise<{ sku: Sku; version: number }>;
  addIntake(
    input: CreateIntakeRequest
  ): Promise<{ intake: Intake; state: InventoryState }>;
  startSoak(
    skuId: string,
    dryWeight: number
  ): Promise<{ batch: SoakBatch; version: number }>;
  finishSoak(batchId: string, wetWeight: number): Promise<FinishSoakResult>;
  submitStockCount(
    items: StockCountItem[],
    date?: string
  ): Promise<SubmitStockCountResult>;
  resetDemoData(): Promise<InventoryState>;
}

export { todayIsoHK };

function categoryPrefix(category: Category): string {
  switch (category) {
    case "鮑魚":
      return "AB";
    case "海參":
      return "SC";
    case "魚翅":
      return "FN";
    case "花膠":
      return "FM";
  }
}

function cloneSeedState(version: number): InventoryState {
  return {
    version,
    updatedAt: new Date().toISOString(),
    skus: SEED_SKUS.map((sku) => ({ ...sku })),
    intakes: SEED_INTAKES.map((intake) => ({
      ...intake,
      lines: intake.lines.map((line) => ({ ...line })),
    })),
    soaks: SEED_SOAKS.map((batch) => ({ ...batch })),
    counts: SEED_COUNTS.map((count) => ({
      ...count,
      items: count.items.map((item) => ({ ...item })),
    })),
    monthlyUsage: SEED_MONTHLY_USAGE.map((point) => ({ ...point })),
    suppliers: [...DEMO_SUPPLIERS],
  };
}

function deepCloneState(state: InventoryState): InventoryState {
  return {
    version: state.version,
    updatedAt: state.updatedAt,
    skus: state.skus.map((sku) => ({ ...sku })),
    intakes: state.intakes.map((intake) => ({
      ...intake,
      lines: intake.lines.map((line) => ({ ...line })),
    })),
    soaks: state.soaks.map((batch) => ({ ...batch })),
    counts: state.counts.map((count) => ({
      ...count,
      items: count.items.map((item) => ({ ...item })),
    })),
    monthlyUsage: state.monthlyUsage.map((point: MonthlyUsagePoint) => ({
      ...point,
    })),
    suppliers: [...state.suppliers],
  };
}

export class InMemorySeedRepository implements InventoryRepository {
  private state: InventoryState;

  constructor() {
    this.state = cloneSeedState(1);
  }

  private bumpVersion(): number {
    this.state.version += 1;
    this.state.updatedAt = new Date().toISOString();
    return this.state.version;
  }

  async getSnapshot(): Promise<InventoryState> {
    return deepCloneState(this.state);
  }

  async getVersion(): Promise<number> {
    return this.state.version;
  }

  async createSku(
    input: CreateSkuRequest
  ): Promise<{ sku: Sku; version: number }> {
    const trimmedName = input.name.trim();
    const duplicate = this.state.skus.some(
      (s) => s.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (duplicate) {
      throw new DomainValidationError(`品項「${trimmedName}」已存在`);
    }

    const created: Sku = {
      id: `sku-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmedName,
      category: input.category,
      unit: input.unit,
      unitPrice: Math.max(0, Math.round(input.unitPrice)),
      theoreticalQty: round2(input.initialQty ?? 0),
      minQty: round2(input.minQty),
      yieldStd: round2(input.yieldStd),
      headCount: input.headCount,
    };

    this.state.skus.push(created);

    // Keep latest stock count baseline aligned with new SKU
    if (this.state.counts.length > 0) {
      this.state.counts[0].items.push({
        skuId: created.id,
        actualQty: created.theoreticalQty,
      });
    }

    const version = this.bumpVersion();
    return { sku: { ...created }, version };
  }

  async addIntake(
    input: CreateIntakeRequest
  ): Promise<{ intake: Intake; state: InventoryState }> {
    // 1. Validate all referenced SKUs exist (or carry a valid skuSnapshot for serverless cold-start recovery) before mutating any state (atomic)
    const skuMap = new Map(this.state.skus.map((s) => [s.id, s]));
    const restoredSkus = new Map<string, Sku>();
    for (const line of input.lines) {
      if (skuMap.has(line.skuId) || restoredSkus.has(line.skuId)) {
        continue;
      }
      if (!line.skuSnapshot) {
        throw new DomainNotFoundError(`找不到系統品項：${line.skuId}`);
      }
      const restored: Sku = {
        id: line.skuId,
        name: line.skuSnapshot.name.trim(),
        category: line.skuSnapshot.category,
        unit: line.skuSnapshot.unit,
        unitPrice: Math.max(0, Math.round(line.skuSnapshot.unitPrice)),
        theoreticalQty: round2(line.skuSnapshot.initialQty ?? 0),
        minQty: round2(line.skuSnapshot.minQty),
        yieldStd: round2(line.skuSnapshot.yieldStd),
        headCount: line.skuSnapshot.headCount,
      };
      restoredSkus.set(restored.id, restored);
    }

    for (const restored of restoredSkus.values()) {
      this.state.skus.push(restored);
      skuMap.set(restored.id, restored);
    }

    const normalizedLines = input.lines.map((line) => ({
      skuId: line.skuId,
      rawName: line.rawName.trim(),
      qty: round2(line.qty),
      unit: line.unit.trim(),
      unitPrice: Math.round(line.unitPrice),
      confidence: line.confidence,
    }));

    const total = Math.round(
      normalizedLines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0)
    );

    const intake: Intake = {
      id: `intake-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      supplier: input.supplier.trim() || "未知供應商",
      invoiceNo: input.invoiceNo?.trim() || undefined,
      date: input.date || todayIsoHK(),
      source: input.source,
      lines: normalizedLines,
      total,
    };

    // Aggregate added qty & latest price per SKU
    const qtyBySku = new Map<string, number>();
    const latestPriceBySku = new Map<string, number>();
    for (const line of normalizedLines) {
      qtyBySku.set(line.skuId, round2((qtyBySku.get(line.skuId) ?? 0) + line.qty));
      if (line.unitPrice > 0) {
        latestPriceBySku.set(line.skuId, line.unitPrice);
      }
    }

    // 2. Update theoreticalQty & unitPrice
    for (const sku of this.state.skus) {
      const added = qtyBySku.get(sku.id);
      if (added !== undefined) {
        sku.theoreticalQty = round2(sku.theoreticalQty + added);
      }
      const nextPrice = latestPriceBySku.get(sku.id);
      if (nextPrice !== undefined) {
        sku.unitPrice = nextPrice;
      }
    }

    // 3. Preserve stock count physical baseline invariant (new deliveries aren't losses)
    if (this.state.counts.length > 0) {
      const latestCount = this.state.counts[0];
      const existingIds = new Set(latestCount.items.map((i) => i.skuId));
      for (const item of latestCount.items) {
        const added = qtyBySku.get(item.skuId);
        if (added !== undefined) {
          item.actualQty = round2(item.actualQty + added);
        }
      }
      for (const [skuId] of qtyBySku) {
        if (!existingIds.has(skuId)) {
          const sku = skuMap.get(skuId)!;
          latestCount.items.push({
            skuId,
            actualQty: sku.theoreticalQty,
          });
        }
      }
    }

    // 4. Prepend immutable ledger record & bump version
    this.state.intakes.unshift(intake);
    this.bumpVersion();

    return {
      intake: {
        ...intake,
        lines: intake.lines.map((l) => ({ ...l })),
      },
      state: deepCloneState(this.state),
    };
  }

  async startSoak(
    skuId: string,
    dryWeight: number
  ): Promise<{ batch: SoakBatch; version: number }> {
    const sku = this.state.skus.find((s) => s.id === skuId);
    if (!sku) {
      throw new DomainNotFoundError(`找不到浸發品項：${skuId}`);
    }
    if (!Number.isFinite(dryWeight) || dryWeight <= 0) {
      throw new DomainValidationError("乾重必須大於 0");
    }

    const today = todayIsoHK();
    const mmdd = `${today.slice(5, 7)}${today.slice(8, 10)}`;
    const prefix = `${categoryPrefix(sku.category)}-${mmdd}`;
    const existingBatchNos = new Set(this.state.soaks.map((b) => b.batchNo));
    let batchNo = prefix;
    let seq = 2;
    while (existingBatchNos.has(batchNo)) {
      batchNo = `${prefix}-${seq}`;
      seq += 1;
    }

    const batch: SoakBatch = {
      id: `soak-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      skuId: sku.id,
      batchNo,
      dryWeight: round2(dryWeight),
      wetWeight: null,
      startedAt: today,
    };

    this.state.soaks.unshift(batch);
    const version = this.bumpVersion();
    return { batch: { ...batch }, version };
  }

  async finishSoak(
    batchId: string,
    wetWeight: number
  ): Promise<FinishSoakResult> {
    const batch = this.state.soaks.find((b) => b.id === batchId);
    if (!batch) {
      throw new DomainNotFoundError(`找不到浸發批次：${batchId}`);
    }
    if (batch.wetWeight !== null) {
      throw new DomainValidationError("此浸發批次已記錄發後重量，請刷新頁面查看最新紀錄");
    }
    if (!Number.isFinite(wetWeight) || wetWeight <= 0) {
      throw new DomainValidationError("發後重量必須大於 0");
    }

    batch.wetWeight = round2(wetWeight);
    batch.finishedAt = todayIsoHK();

    const sku = this.state.skus.find((s) => s.id === batch.skuId);
    const computedRate = yieldRate(batch);
    const abnormal = isYieldAbnormal(batch, sku);
    const version = this.bumpVersion();

    return {
      batch: { ...batch },
      yieldRate: computedRate !== null ? round2(computedRate) : null,
      isAbnormal: abnormal,
      version,
    };
  }

  async submitStockCount(
    items: StockCountItem[],
    date?: string
  ): Promise<SubmitStockCountResult> {
    const skuMap = new Map(this.state.skus.map((s) => [s.id, s]));
    const submittedBySku = new Map<string, number>();

    for (const item of items) {
      if (!skuMap.has(item.skuId)) {
        throw new DomainNotFoundError(`盤點包含未知品項：${item.skuId}`);
      }
      if (!Number.isFinite(item.actualQty) || item.actualQty < 0) {
        throw new DomainValidationError("實盤數量不可為負數");
      }
      submittedBySku.set(item.skuId, round2(item.actualQty));
    }

    // Build complete count snapshot covering every current SKU cleanly
    const previousLatest = new Map(
      this.state.counts[0]?.items.map((i) => [i.skuId, i.actualQty]) ?? []
    );

    const completeItems: StockCountItem[] = this.state.skus.map((sku) => ({
      skuId: sku.id,
      actualQty:
        submittedBySku.get(sku.id) ??
        previousLatest.get(sku.id) ??
        sku.theoreticalQty,
    }));

    const count: StockCount = {
      id: `count-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      date: date || todayIsoHK(),
      items: completeItems,
    };

    this.state.counts.unshift(count);
    const totalVariance = totalVarianceValue(this.state.skus, count);
    const version = this.bumpVersion();

    return {
      count: {
        ...count,
        items: count.items.map((i) => ({ ...i })),
      },
      totalVariance,
      version,
    };
  }

  async resetDemoData(): Promise<InventoryState> {
    // Strictly monotonic version so polling clients with ?sinceVersion=N detect reset
    const nextVersion = this.state.version + 1;
    this.state = cloneSeedState(nextVersion);
    return deepCloneState(this.state);
  }
}

export const inventoryRepository = new InMemorySeedRepository();
