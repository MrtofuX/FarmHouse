import type pg from "pg";
import {
  isYieldAbnormal,
  round2,
  totalVarianceValue,
  yieldRate,
} from "../src/lib/calc.ts";
import {
  DEMO_SUPPLIERS,
  SEED_COUNTS,
  SEED_INTAKES,
  SEED_MONTHLY_USAGE,
  SEED_SKUS,
  SEED_SOAKS,
} from "../src/lib/data/seed.ts";
import { todayIsoHK } from "../src/lib/date.ts";
import { CATEGORY_META } from "../src/lib/schemas.ts";
import type {
  AccountId,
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
  Unit,
  UpdateSkuRequest,
} from "../src/lib/schemas.ts";
import { ensureDatabaseReady, getDbPool, isDatabaseConfigured } from "./db.ts";
import { DomainNotFoundError, DomainValidationError } from "./middleware.ts";

export interface FinishSoakResult {
  batch: SoakBatch;
  yieldRate: number | null;
  isAbnormal: boolean;
  version: number;
}

export interface SubmitStockCountResult {
  count: StockCount;
  totalVariance: number;
  skus: Sku[];
  version: number;
}

export interface InventoryRepository {
  readonly storageType: "postgres" | "memory-seed";
  getSnapshot(): Promise<InventoryState>;
  getVersion(): Promise<number>;
  createSku(input: CreateSkuRequest): Promise<{ sku: Sku; version: number }>;
  updateSku(
    skuId: string,
    patch: UpdateSkuRequest
  ): Promise<{ sku: Sku; version: number }>;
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
    date?: string,
    syncTheoretical?: boolean
  ): Promise<SubmitStockCountResult>;
  resetDemoData(): Promise<InventoryState>;
}

export { todayIsoHK };

function categoryPrefix(category: Category): string {
  return CATEGORY_META[category].batchPrefix;
}

function generateItemCode(category: Category, existingCodes: Set<string>): string {
  const prefix = CATEGORY_META[category].summaryType;
  let seq = existingCodes.size + 1;
  let code = `CUSTOM-${prefix}-${String(seq).padStart(3, "0")}`;
  while (existingCodes.has(code.toLowerCase())) {
    seq += 1;
    code = `CUSTOM-${prefix}-${String(seq).padStart(3, "0")}`;
  }
  return code;
}

function cloneSeedState(version: number): InventoryState {
  return {
    version,
    updatedAt: new Date().toISOString(),
    storage: "memory-seed",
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
    storage: state.storage,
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

/* -------------------------------------------------------------------------- */
/* In-Memory Real-Seed Repository (Fallback when DATABASE_URL is unset)       */
/* -------------------------------------------------------------------------- */

export class InMemorySeedRepository implements InventoryRepository {
  readonly storageType = "memory-seed" as const;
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

    const existingCodes = new Set(
      this.state.skus.map((s) => s.itemCode.trim().toLowerCase())
    );
    const requestedCode = input.itemCode?.trim();
    if (requestedCode && existingCodes.has(requestedCode.toLowerCase())) {
      throw new DomainValidationError(`貨品編號「${requestedCode}」已存在`);
    }

    const meta = CATEGORY_META[input.category];
    const created: Sku = {
      id: `sku-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      itemCode: requestedCode || generateItemCode(input.category, existingCodes),
      name: trimmedName,
      category: input.category,
      typeNameEn: meta.typeNameEn,
      summaryType: meta.summaryType,
      accountId: meta.accountId,
      accountDescription: meta.accountDescription,
      unit: input.unit,
      unitPrice: Math.max(0, round2(input.unitPrice)),
      theoreticalQty: round2(input.initialQty ?? 0),
      minQty: round2(input.minQty),
      yieldStd: round2(input.yieldStd),
      headCount: input.headCount,
    };

    this.state.skus.push(created);

    if (this.state.counts.length > 0) {
      this.state.counts[0].items.push({
        skuId: created.id,
        actualQty: created.theoreticalQty,
      });
    }

    const version = this.bumpVersion();
    return { sku: { ...created }, version };
  }

  async updateSku(
    skuId: string,
    patch: UpdateSkuRequest
  ): Promise<{ sku: Sku; version: number }> {
    const sku = this.state.skus.find((s) => s.id === skuId);
    if (!sku) {
      throw new DomainNotFoundError(`找不到系統品項：${skuId}`);
    }

    if (patch.name !== undefined) {
      const nextName = patch.name.trim();
      const dupName = this.state.skus.some(
        (s) => s.id !== skuId && s.name.trim().toLowerCase() === nextName.toLowerCase()
      );
      if (dupName) {
        throw new DomainValidationError(`品項「${nextName}」已存在`);
      }
      sku.name = nextName;
    }

    if (patch.itemCode !== undefined) {
      const nextCode = patch.itemCode.trim();
      const dupCode = this.state.skus.some(
        (s) =>
          s.id !== skuId && s.itemCode.trim().toLowerCase() === nextCode.toLowerCase()
      );
      if (dupCode) {
        throw new DomainValidationError(`貨品編號「${nextCode}」已存在`);
      }
      sku.itemCode = nextCode;
    }

    if (patch.category !== undefined) {
      const meta = CATEGORY_META[patch.category];
      sku.category = patch.category;
      sku.typeNameEn = meta.typeNameEn;
      sku.summaryType = meta.summaryType;
      sku.accountId = meta.accountId;
      sku.accountDescription = meta.accountDescription;
    }

    if (patch.unit !== undefined) sku.unit = patch.unit;
    if (patch.unitPrice !== undefined) sku.unitPrice = Math.max(0, round2(patch.unitPrice));
    if (patch.theoreticalQty !== undefined) {
      sku.theoreticalQty = Math.max(0, round2(patch.theoreticalQty));
    }
    if (patch.minQty !== undefined) sku.minQty = Math.max(0, round2(patch.minQty));
    if (patch.yieldStd !== undefined) sku.yieldStd = round2(patch.yieldStd);
    if (patch.headCount !== undefined) {
      sku.headCount = patch.headCount === null ? undefined : patch.headCount;
    }

    const version = this.bumpVersion();
    return { sku: { ...sku }, version };
  }

  async addIntake(
    input: CreateIntakeRequest
  ): Promise<{ intake: Intake; state: InventoryState }> {
    const skuMap = new Map(this.state.skus.map((s) => [s.id, s]));
    const restoredSkus = new Map<string, Sku>();
    const existingCodes = new Set(
      this.state.skus.map((s) => s.itemCode.trim().toLowerCase())
    );

    for (const line of input.lines) {
      if (skuMap.has(line.skuId) || restoredSkus.has(line.skuId)) {
        continue;
      }
      if (!line.skuSnapshot) {
        throw new DomainNotFoundError(`找不到系統品項：${line.skuId}`);
      }
      const meta = CATEGORY_META[line.skuSnapshot.category];
      const itemCode =
        line.skuSnapshot.itemCode?.trim() ||
        generateItemCode(line.skuSnapshot.category, existingCodes);
      existingCodes.add(itemCode.toLowerCase());

      const restored: Sku = {
        id: line.skuId,
        itemCode,
        name: line.skuSnapshot.name.trim(),
        category: line.skuSnapshot.category,
        typeNameEn: meta.typeNameEn,
        summaryType: meta.summaryType,
        accountId: meta.accountId,
        accountDescription: meta.accountDescription,
        unit: line.skuSnapshot.unit,
        unitPrice: Math.max(0, round2(line.skuSnapshot.unitPrice)),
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
      unitPrice: round2(line.unitPrice),
      confidence: line.confidence,
    }));

    const total = round2(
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

    const qtyBySku = new Map<string, number>();
    const latestPriceBySku = new Map<string, number>();
    for (const line of normalizedLines) {
      qtyBySku.set(line.skuId, round2((qtyBySku.get(line.skuId) ?? 0) + line.qty));
      if (line.unitPrice > 0) {
        latestPriceBySku.set(line.skuId, line.unitPrice);
      }
    }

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
    date?: string,
    syncTheoretical = false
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

    const totalVariance = totalVarianceValue(this.state.skus, count);

    if (syncTheoretical) {
      for (const item of completeItems) {
        const sku = skuMap.get(item.skuId);
        if (sku) {
          sku.theoreticalQty = item.actualQty;
        }
      }
    }

    this.state.counts.unshift(count);
    const version = this.bumpVersion();

    return {
      count: {
        ...count,
        items: count.items.map((i) => ({ ...i })),
      },
      totalVariance,
      skus: this.state.skus.map((s) => ({ ...s })),
      version,
    };
  }

  async resetDemoData(): Promise<InventoryState> {
    const nextVersion = this.state.version + 1;
    this.state = cloneSeedState(nextVersion);
    return deepCloneState(this.state);
  }
}

/* -------------------------------------------------------------------------- */
/* Supabase PostgreSQL Repository (Active when DATABASE_URL is configured)    */
/* -------------------------------------------------------------------------- */

interface SkuRow {
  id: string;
  item_code: string;
  name: string;
  category: string;
  type_name_en: string;
  summary_type: string;
  account_id: string;
  account_description: string;
  unit: string;
  unit_price: number;
  theoretical_qty: number;
  min_qty: number;
  yield_std: number;
  head_count: number | null;
}

function mapSkuRow(row: SkuRow): Sku {
  return {
    id: row.id,
    itemCode: row.item_code,
    name: row.name,
    category: row.category as Category,
    typeNameEn: row.type_name_en,
    summaryType: row.summary_type,
    accountId: row.account_id as AccountId,
    accountDescription: row.account_description,
    unit: row.unit as Unit,
    unitPrice: Number(row.unit_price),
    theoreticalQty: Number(row.theoretical_qty),
    minQty: Number(row.min_qty),
    yieldStd: Number(row.yield_std),
    ...(row.head_count !== null ? { headCount: Number(row.head_count) } : {}),
  };
}

export class PostgresInventoryRepository implements InventoryRepository {
  readonly storageType = "postgres" as const;

  private async withReadyPool(): Promise<pg.Pool> {
    const pool = getDbPool();
    await ensureDatabaseReady(pool);
    return pool;
  }

  private async bumpVersionTx(client: pg.PoolClient): Promise<number> {
    const res = await client.query<{ version: number }>(
      `UPDATE inventory_meta
       SET version = version + 1, updated_at = NOW()
       WHERE key = 'state'
       RETURNING version`
    );
    if (res.rows[0]) return res.rows[0].version;
    const inserted = await client.query<{ version: number }>(
      `INSERT INTO inventory_meta (key, version, updated_at)
       VALUES ('state', 2, NOW())
       ON CONFLICT (key) DO UPDATE SET version = inventory_meta.version + 1, updated_at = NOW()
       RETURNING version`
    );
    return inserted.rows[0].version;
  }

  async getVersion(): Promise<number> {
    const pool = await this.withReadyPool();
    const res = await pool.query<{ version: number }>(
      "SELECT version FROM inventory_meta WHERE key = 'state'"
    );
    return res.rows[0]?.version ?? 1;
  }

  async getSnapshot(): Promise<InventoryState> {
    const pool = await this.withReadyPool();
    const [metaRes, skusRes, intakesRes, intakeLinesRes, soaksRes, countsRes, countItemsRes] =
      await Promise.all([
        pool.query<{ version: number; updated_at: Date }>(
          "SELECT version, updated_at FROM inventory_meta WHERE key = 'state'"
        ),
        pool.query<SkuRow>(
          `SELECT id, item_code, name, category, type_name_en, summary_type,
                  account_id, account_description, unit, unit_price,
                  theoretical_qty, min_qty, yield_std, head_count
           FROM skus
           ORDER BY sort_order ASC, item_code ASC`
        ),
        pool.query<{
          id: string;
          supplier: string;
          invoice_no: string | null;
          date: string;
          source: string;
          total: number;
        }>(
          `SELECT id, supplier, invoice_no, date, source, total
           FROM intakes
           ORDER BY created_at DESC
           LIMIT 100`
        ),
        pool.query<{
          intake_id: string;
          sku_id: string | null;
          raw_name: string;
          qty: number;
          unit: string;
          unit_price: number;
          confidence: number;
        }>(
          `SELECT intake_id, sku_id, raw_name, qty, unit, unit_price, confidence
           FROM intake_lines
           ORDER BY id ASC`
        ),
        pool.query<{
          id: string;
          sku_id: string;
          batch_no: string;
          dry_weight: number;
          wet_weight: number | null;
          started_at: string;
          finished_at: string | null;
        }>(
          `SELECT id, sku_id, batch_no, dry_weight, wet_weight, started_at, finished_at
           FROM soaks
           ORDER BY created_at DESC
           LIMIT 100`
        ),
        pool.query<{ id: string; date: string }>(
          `SELECT id, date FROM stock_counts ORDER BY created_at DESC LIMIT 30`
        ),
        pool.query<{ count_id: string; sku_id: string; actual_qty: number }>(
          `SELECT count_id, sku_id, actual_qty FROM stock_count_items ORDER BY id ASC`
        ),
      ]);

    const linesByIntake = new Map<string, Intake["lines"]>();
    for (const row of intakeLinesRes.rows) {
      const list = linesByIntake.get(row.intake_id) ?? [];
      list.push({
        skuId: row.sku_id,
        rawName: row.raw_name,
        qty: Number(row.qty),
        unit: row.unit,
        unitPrice: Number(row.unit_price),
        confidence: Number(row.confidence),
      });
      linesByIntake.set(row.intake_id, list);
    }

    const itemsByCount = new Map<string, StockCountItem[]>();
    for (const row of countItemsRes.rows) {
      const list = itemsByCount.get(row.count_id) ?? [];
      list.push({
        skuId: row.sku_id,
        actualQty: Number(row.actual_qty),
      });
      itemsByCount.set(row.count_id, list);
    }

    const intakes: Intake[] = intakesRes.rows.map((r) => ({
      id: r.id,
      supplier: r.supplier,
      ...(r.invoice_no ? { invoiceNo: r.invoice_no } : {}),
      date: r.date,
      source: r.source === "ocr" ? "ocr" : "manual",
      lines: linesByIntake.get(r.id) ?? [],
      total: Number(r.total),
    }));

    const soaks: SoakBatch[] = soaksRes.rows.map((r) => ({
      id: r.id,
      skuId: r.sku_id,
      batchNo: r.batch_no,
      dryWeight: Number(r.dry_weight),
      wetWeight: r.wet_weight !== null ? Number(r.wet_weight) : null,
      startedAt: r.started_at,
      ...(r.finished_at ? { finishedAt: r.finished_at } : {}),
    }));

    const counts: StockCount[] = countsRes.rows.map((r) => ({
      id: r.id,
      date: r.date,
      items: itemsByCount.get(r.id) ?? [],
    }));

    // Build monthly usage rollup from recorded intakes (grouped by YYYY-MM)
    const skuMap = new Map(skusRes.rows.map((s) => [s.id, s]));
    const usageByMonth = new Map<string, { cost: number; mawCost: number }>();
    for (const intake of intakes) {
      const monthKey = intake.date.slice(0, 7);
      const entry = usageByMonth.get(monthKey) ?? { cost: 0, mawCost: 0 };
      entry.cost += intake.total;
      for (const l of intake.lines) {
        const sku = l.skuId ? skuMap.get(l.skuId) : undefined;
        if (sku?.category === "花膠") {
          entry.mawCost += Math.round(l.qty * l.unitPrice);
        }
      }
      usageByMonth.set(monthKey, entry);
    }
    const monthlyUsage: MonthlyUsagePoint[] = Array.from(usageByMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([ym, vals]) => ({
        month: `${Number(ym.slice(5, 7))}月`,
        cost: Math.round(vals.cost),
        mawCost: Math.round(vals.mawCost),
      }));

    return {
      version: metaRes.rows[0]?.version ?? 1,
      updatedAt: metaRes.rows[0]?.updated_at?.toISOString() ?? new Date().toISOString(),
      storage: "postgres",
      skus: skusRes.rows.map(mapSkuRow),
      intakes,
      soaks,
      counts,
      monthlyUsage,
      suppliers: [...DEMO_SUPPLIERS],
    };
  }

  async createSku(
    input: CreateSkuRequest
  ): Promise<{ sku: Sku; version: number }> {
    const pool = await this.withReadyPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const trimmedName = input.name.trim();
      const dupName = await client.query(
        "SELECT 1 FROM skus WHERE LOWER(TRIM(name)) = LOWER($1)",
        [trimmedName]
      );
      if (dupName.rowCount && dupName.rowCount > 0) {
        throw new DomainValidationError(`品項「${trimmedName}」已存在`);
      }

      const codesRes = await client.query<{ item_code: string }>(
        "SELECT item_code FROM skus"
      );
      const existingCodes = new Set(
        codesRes.rows.map((r) => r.item_code.trim().toLowerCase())
      );
      const requestedCode = input.itemCode?.trim();
      if (requestedCode && existingCodes.has(requestedCode.toLowerCase())) {
        throw new DomainValidationError(`貨品編號「${requestedCode}」已存在`);
      }

      const maxSortRes = await client.query<{ max_sort: number }>(
        "SELECT COALESCE(MAX(sort_order), 0)::int AS max_sort FROM skus"
      );
      const nextSort = (maxSortRes.rows[0]?.max_sort ?? 0) + 1;

      const meta = CATEGORY_META[input.category];
      const created: Sku = {
        id: `sku-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        itemCode: requestedCode || generateItemCode(input.category, existingCodes),
        name: trimmedName,
        category: input.category,
        typeNameEn: meta.typeNameEn,
        summaryType: meta.summaryType,
        accountId: meta.accountId,
        accountDescription: meta.accountDescription,
        unit: input.unit,
        unitPrice: Math.max(0, round2(input.unitPrice)),
        theoreticalQty: round2(input.initialQty ?? 0),
        minQty: round2(input.minQty),
        yieldStd: round2(input.yieldStd),
        ...(input.headCount !== undefined ? { headCount: input.headCount } : {}),
      };

      await client.query(
        `INSERT INTO skus (
           id, item_code, name, category, type_name_en, summary_type,
           account_id, account_description, unit, unit_price,
           theoretical_qty, min_qty, yield_std, head_count, sort_order
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10,
           $11, $12, $13, $14, $15
         )`,
        [
          created.id,
          created.itemCode,
          created.name,
          created.category,
          created.typeNameEn,
          created.summaryType,
          created.accountId,
          created.accountDescription,
          created.unit,
          created.unitPrice,
          created.theoreticalQty,
          created.minQty,
          created.yieldStd,
          created.headCount ?? null,
          nextSort,
        ]
      );

      const latestCountRes = await client.query<{ id: string }>(
        "SELECT id FROM stock_counts ORDER BY created_at DESC LIMIT 1"
      );
      if (latestCountRes.rows[0]) {
        await client.query(
          `INSERT INTO stock_count_items (count_id, sku_id, actual_qty)
           VALUES ($1, $2, $3)`,
          [latestCountRes.rows[0].id, created.id, created.theoreticalQty]
        );
      }

      const version = await this.bumpVersionTx(client);
      await client.query("COMMIT");
      return { sku: created, version };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async updateSku(
    skuId: string,
    patch: UpdateSkuRequest
  ): Promise<{ sku: Sku; version: number }> {
    const pool = await this.withReadyPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const currentRes = await client.query<SkuRow>(
        `SELECT id, item_code, name, category, type_name_en, summary_type,
                account_id, account_description, unit, unit_price,
                theoretical_qty, min_qty, yield_std, head_count
         FROM skus WHERE id = $1`,
        [skuId]
      );
      if (!currentRes.rows[0]) {
        throw new DomainNotFoundError(`找不到系統品項：${skuId}`);
      }
      const existing = mapSkuRow(currentRes.rows[0]);

      const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
      if (patch.name !== undefined) {
        const dup = await client.query(
          "SELECT 1 FROM skus WHERE id <> $1 AND LOWER(TRIM(name)) = LOWER($2)",
          [skuId, nextName]
        );
        if (dup.rowCount && dup.rowCount > 0) {
          throw new DomainValidationError(`品項「${nextName}」已存在`);
        }
      }

      const nextCode =
        patch.itemCode !== undefined ? patch.itemCode.trim() : existing.itemCode;
      if (patch.itemCode !== undefined) {
        const dup = await client.query(
          "SELECT 1 FROM skus WHERE id <> $1 AND LOWER(TRIM(item_code)) = LOWER($2)",
          [skuId, nextCode]
        );
        if (dup.rowCount && dup.rowCount > 0) {
          throw new DomainValidationError(`貨品編號「${nextCode}」已存在`);
        }
      }

      const nextCategory = patch.category ?? existing.category;
      const meta = CATEGORY_META[nextCategory];
      const updated: Sku = {
        ...existing,
        itemCode: nextCode,
        name: nextName,
        category: nextCategory,
        typeNameEn: meta.typeNameEn,
        summaryType: meta.summaryType,
        accountId: meta.accountId,
        accountDescription: meta.accountDescription,
        unit: patch.unit ?? existing.unit,
        unitPrice:
          patch.unitPrice !== undefined
            ? Math.max(0, round2(patch.unitPrice))
            : existing.unitPrice,
        theoreticalQty:
          patch.theoreticalQty !== undefined
            ? Math.max(0, round2(patch.theoreticalQty))
            : existing.theoreticalQty,
        minQty:
          patch.minQty !== undefined
            ? Math.max(0, round2(patch.minQty))
            : existing.minQty,
        yieldStd:
          patch.yieldStd !== undefined ? round2(patch.yieldStd) : existing.yieldStd,
        headCount:
          patch.headCount === undefined
            ? existing.headCount
            : patch.headCount === null
            ? undefined
            : patch.headCount,
      };

      await client.query(
        `UPDATE skus
         SET item_code = $2,
             name = $3,
             category = $4,
             type_name_en = $5,
             summary_type = $6,
             account_id = $7,
             account_description = $8,
             unit = $9,
             unit_price = $10,
             theoretical_qty = $11,
             min_qty = $12,
             yield_std = $13,
             head_count = $14,
             updated_at = NOW()
         WHERE id = $1`,
        [
          updated.id,
          updated.itemCode,
          updated.name,
          updated.category,
          updated.typeNameEn,
          updated.summaryType,
          updated.accountId,
          updated.accountDescription,
          updated.unit,
          updated.unitPrice,
          updated.theoreticalQty,
          updated.minQty,
          updated.yieldStd,
          updated.headCount ?? null,
        ]
      );

      const version = await this.bumpVersionTx(client);
      await client.query("COMMIT");
      return { sku: updated, version };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async addIntake(
    input: CreateIntakeRequest
  ): Promise<{ intake: Intake; state: InventoryState }> {
    const pool = await this.withReadyPool();
    const client = await pool.connect();
    let createdIntake: Intake;
    try {
      await client.query("BEGIN");

      const existingRes = await client.query<{ id: string; item_code: string }>(
        "SELECT id, item_code FROM skus"
      );
      const existingIds = new Set(existingRes.rows.map((r) => r.id));
      const existingCodes = new Set(
        existingRes.rows.map((r) => r.item_code.trim().toLowerCase())
      );

      for (const line of input.lines) {
        if (existingIds.has(line.skuId)) continue;
        if (!line.skuSnapshot) {
          throw new DomainNotFoundError(`找不到系統品項：${line.skuId}`);
        }
        const meta = CATEGORY_META[line.skuSnapshot.category];
        const code =
          line.skuSnapshot.itemCode?.trim() ||
          generateItemCode(line.skuSnapshot.category, existingCodes);
        existingCodes.add(code.toLowerCase());
        existingIds.add(line.skuId);

        await client.query(
          `INSERT INTO skus (
             id, item_code, name, category, type_name_en, summary_type,
             account_id, account_description, unit, unit_price,
             theoretical_qty, min_qty, yield_std, head_count, sort_order
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,999)
           ON CONFLICT (id) DO NOTHING`,
          [
            line.skuId,
            code,
            line.skuSnapshot.name.trim(),
            line.skuSnapshot.category,
            meta.typeNameEn,
            meta.summaryType,
            meta.accountId,
            meta.accountDescription,
            line.skuSnapshot.unit,
            Math.max(0, round2(line.skuSnapshot.unitPrice)),
            round2(line.skuSnapshot.initialQty ?? 0),
            round2(line.skuSnapshot.minQty),
            round2(line.skuSnapshot.yieldStd),
            line.skuSnapshot.headCount ?? null,
          ]
        );
      }

      const normalizedLines = input.lines.map((line) => ({
        skuId: line.skuId,
        rawName: line.rawName.trim(),
        qty: round2(line.qty),
        unit: line.unit.trim(),
        unitPrice: round2(line.unitPrice),
        confidence: line.confidence,
      }));
      const total = round2(
        normalizedLines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0)
      );

      createdIntake = {
        id: `intake-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        supplier: input.supplier.trim() || "未知供應商",
        invoiceNo: input.invoiceNo?.trim() || undefined,
        date: input.date || todayIsoHK(),
        source: input.source,
        lines: normalizedLines,
        total,
      };

      await client.query(
        `INSERT INTO intakes (id, supplier, invoice_no, date, source, total)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          createdIntake.id,
          createdIntake.supplier,
          createdIntake.invoiceNo ?? null,
          createdIntake.date,
          createdIntake.source,
          createdIntake.total,
        ]
      );

      const qtyBySku = new Map<string, number>();
      const priceBySku = new Map<string, number>();
      for (const line of normalizedLines) {
        await client.query(
          `INSERT INTO intake_lines (intake_id, sku_id, raw_name, qty, unit, unit_price, confidence)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            createdIntake.id,
            line.skuId,
            line.rawName,
            line.qty,
            line.unit,
            line.unitPrice,
            line.confidence,
          ]
        );
        qtyBySku.set(line.skuId, round2((qtyBySku.get(line.skuId) ?? 0) + line.qty));
        if (line.unitPrice > 0) {
          priceBySku.set(line.skuId, line.unitPrice);
        }
      }

      for (const [skuId, added] of qtyBySku) {
        const nextPrice = priceBySku.get(skuId);
        if (nextPrice !== undefined) {
          await client.query(
            `UPDATE skus
             SET theoretical_qty = ROUND((theoretical_qty + $2)::numeric, 2)::double precision,
                 unit_price = $3,
                 updated_at = NOW()
             WHERE id = $1`,
            [skuId, added, nextPrice]
          );
        } else {
          await client.query(
            `UPDATE skus
             SET theoretical_qty = ROUND((theoretical_qty + $2)::numeric, 2)::double precision,
                 updated_at = NOW()
             WHERE id = $1`,
            [skuId, added]
          );
        }
      }

      // Keep latest stock count baseline aligned so deliveries aren't falsely flagged as losses
      const latestCountRes = await client.query<{ id: string }>(
        "SELECT id FROM stock_counts ORDER BY created_at DESC LIMIT 1"
      );
      if (latestCountRes.rows[0]) {
        const countId = latestCountRes.rows[0].id;
        for (const [skuId, added] of qtyBySku) {
          const updated = await client.query(
            `UPDATE stock_count_items
             SET actual_qty = ROUND((actual_qty + $3)::numeric, 2)::double precision
             WHERE count_id = $1 AND sku_id = $2`,
            [countId, skuId, added]
          );
          if (!updated.rowCount) {
            const skuRes = await client.query<{ theoretical_qty: number }>(
              "SELECT theoretical_qty FROM skus WHERE id = $1",
              [skuId]
            );
            await client.query(
              `INSERT INTO stock_count_items (count_id, sku_id, actual_qty)
               VALUES ($1, $2, $3)`,
              [countId, skuId, skuRes.rows[0]?.theoretical_qty ?? added]
            );
          }
        }
      }

      await this.bumpVersionTx(client);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    const state = await this.getSnapshot();
    return { intake: createdIntake, state };
  }

  async startSoak(
    skuId: string,
    dryWeight: number
  ): Promise<{ batch: SoakBatch; version: number }> {
    const pool = await this.withReadyPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const skuRes = await client.query<{ id: string; category: string }>(
        "SELECT id, category FROM skus WHERE id = $1",
        [skuId]
      );
      if (!skuRes.rows[0]) {
        throw new DomainNotFoundError(`找不到浸發品項：${skuId}`);
      }
      if (!Number.isFinite(dryWeight) || dryWeight <= 0) {
        throw new DomainValidationError("乾重必須大於 0");
      }

      const today = todayIsoHK();
      const mmdd = `${today.slice(5, 7)}${today.slice(8, 10)}`;
      const prefix = `${categoryPrefix(skuRes.rows[0].category as Category)}-${mmdd}`;
      const existingNos = await client.query<{ batch_no: string }>(
        "SELECT batch_no FROM soaks WHERE batch_no LIKE $1",
        [`${prefix}%`]
      );
      const used = new Set(existingNos.rows.map((r) => r.batch_no));
      let batchNo = prefix;
      let seq = 2;
      while (used.has(batchNo)) {
        batchNo = `${prefix}-${seq}`;
        seq += 1;
      }

      const batch: SoakBatch = {
        id: `soak-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        skuId,
        batchNo,
        dryWeight: round2(dryWeight),
        wetWeight: null,
        startedAt: today,
      };

      await client.query(
        `INSERT INTO soaks (id, sku_id, batch_no, dry_weight, wet_weight, started_at)
         VALUES ($1, $2, $3, $4, NULL, $5)`,
        [batch.id, batch.skuId, batch.batchNo, batch.dryWeight, batch.startedAt]
      );

      const version = await this.bumpVersionTx(client);
      await client.query("COMMIT");
      return { batch, version };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async finishSoak(
    batchId: string,
    wetWeight: number
  ): Promise<FinishSoakResult> {
    const pool = await this.withReadyPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const batchRes = await client.query<{
        id: string;
        sku_id: string;
        batch_no: string;
        dry_weight: number;
        wet_weight: number | null;
        started_at: string;
      }>(
        "SELECT id, sku_id, batch_no, dry_weight, wet_weight, started_at FROM soaks WHERE id = $1",
        [batchId]
      );
      if (!batchRes.rows[0]) {
        throw new DomainNotFoundError(`找不到浸發批次：${batchId}`);
      }
      if (batchRes.rows[0].wet_weight !== null) {
        throw new DomainValidationError("此浸發批次已記錄發後重量，請刷新頁面查看最新紀錄");
      }
      if (!Number.isFinite(wetWeight) || wetWeight <= 0) {
        throw new DomainValidationError("發後重量必須大於 0");
      }

      const finishedAt = todayIsoHK();
      const roundedWet = round2(wetWeight);
      await client.query(
        "UPDATE soaks SET wet_weight = $2, finished_at = $3 WHERE id = $1",
        [batchId, roundedWet, finishedAt]
      );

      const skuRes = await client.query<{ yield_std: number }>(
        "SELECT yield_std FROM skus WHERE id = $1",
        [batchRes.rows[0].sku_id]
      );

      const batch: SoakBatch = {
        id: batchRes.rows[0].id,
        skuId: batchRes.rows[0].sku_id,
        batchNo: batchRes.rows[0].batch_no,
        dryWeight: Number(batchRes.rows[0].dry_weight),
        wetWeight: roundedWet,
        startedAt: batchRes.rows[0].started_at,
        finishedAt,
      };

      const computedRate = yieldRate(batch);
      const abnormal = isYieldAbnormal(
        batch,
        skuRes.rows[0] ? { yieldStd: Number(skuRes.rows[0].yield_std) } : undefined
      );
      const version = await this.bumpVersionTx(client);
      await client.query("COMMIT");

      return {
        batch,
        yieldRate: computedRate !== null ? round2(computedRate) : null,
        isAbnormal: abnormal,
        version,
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async submitStockCount(
    items: StockCountItem[],
    date?: string,
    syncTheoretical = false
  ): Promise<SubmitStockCountResult> {
    const pool = await this.withReadyPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const skusRes = await client.query<SkuRow>(
        `SELECT id, item_code, name, category, type_name_en, summary_type,
                account_id, account_description, unit, unit_price,
                theoretical_qty, min_qty, yield_std, head_count
         FROM skus
         ORDER BY sort_order ASC, item_code ASC`
      );
      const skus = skusRes.rows.map(mapSkuRow);
      const skuMap = new Map(skus.map((s) => [s.id, s]));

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

      const prevCountRes = await client.query<{ id: string }>(
        "SELECT id FROM stock_counts ORDER BY created_at DESC LIMIT 1"
      );
      const prevMap = new Map<string, number>();
      if (prevCountRes.rows[0]) {
        const prevItemsRes = await client.query<{ sku_id: string; actual_qty: number }>(
          "SELECT sku_id, actual_qty FROM stock_count_items WHERE count_id = $1",
          [prevCountRes.rows[0].id]
        );
        for (const r of prevItemsRes.rows) {
          prevMap.set(r.sku_id, Number(r.actual_qty));
        }
      }

      const completeItems: StockCountItem[] = skus.map((sku) => ({
        skuId: sku.id,
        actualQty:
          submittedBySku.get(sku.id) ??
          prevMap.get(sku.id) ??
          sku.theoreticalQty,
      }));

      const count: StockCount = {
        id: `count-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        date: date || todayIsoHK(),
        items: completeItems,
      };

      const totalVariance = totalVarianceValue(skus, count);

      await client.query(
        "INSERT INTO stock_counts (id, date) VALUES ($1, $2)",
        [count.id, count.date]
      );

      for (const item of completeItems) {
        await client.query(
          `INSERT INTO stock_count_items (count_id, sku_id, actual_qty)
           VALUES ($1, $2, $3)`,
          [count.id, item.skuId, item.actualQty]
        );
        if (syncTheoretical) {
          await client.query(
            "UPDATE skus SET theoretical_qty = $2, updated_at = NOW() WHERE id = $1",
            [item.skuId, item.actualQty]
          );
          const sku = skuMap.get(item.skuId);
          if (sku) sku.theoreticalQty = item.actualQty;
        }
      }

      const version = await this.bumpVersionTx(client);
      await client.query("COMMIT");
      return { count, totalVariance, skus, version };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async resetDemoData(): Promise<InventoryState> {
    const pool = await this.withReadyPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM stock_count_items");
      await client.query("DELETE FROM stock_counts");
      await client.query("DELETE FROM soaks");
      await client.query("DELETE FROM intake_lines");
      await client.query("DELETE FROM intakes");
      await client.query("DELETE FROM skus");

      for (let i = 0; i < SEED_SKUS.length; i += 1) {
        const sku = SEED_SKUS[i];
        await client.query(
          `INSERT INTO skus (
             id, item_code, name, category, type_name_en, summary_type,
             account_id, account_description, unit, unit_price,
             theoretical_qty, min_qty, yield_std, head_count, sort_order
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10,
             $11, $12, $13, $14, $15
           )`,
          [
            sku.id,
            sku.itemCode,
            sku.name,
            sku.category,
            sku.typeNameEn,
            sku.summaryType,
            sku.accountId,
            sku.accountDescription,
            sku.unit,
            sku.unitPrice,
            sku.theoreticalQty,
            sku.minQty,
            sku.yieldStd,
            sku.headCount ?? null,
            i + 1,
          ]
        );
      }

      await this.bumpVersionTx(client);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    return this.getSnapshot();
  }
}

export function createDefaultInventoryRepository(): InventoryRepository {
  if (isDatabaseConfigured()) {
    return new PostgresInventoryRepository();
  }
  return new InMemorySeedRepository();
}

export const inventoryRepository: InventoryRepository =
  createDefaultInventoryRepository();
