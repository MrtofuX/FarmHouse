import {
  DEMO_SUPPLIERS,
  SEED_COUNTS,
  SEED_INTAKES,
  SEED_MONTHLY_USAGE,
  SEED_SKUS,
  SEED_SOAKS,
} from "./seed";
import type {
  CreateIntakeRequest,
  CreateSkuRequest,
  Intake,
  InventoryState,
  MonthlyUsagePoint,
  Sku,
  SoakBatch,
  StockCount,
  StockCountItem,
} from "../schemas";

export interface InventorySnapshot {
  version: number;
  updatedAt: string;
  skus: Sku[];
  soaks: SoakBatch[];
  counts: StockCount[];
  intakes: Intake[];
  monthlyUsage: MonthlyUsagePoint[];
  suppliers: string[];
}

export class ApiRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
  }
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    // Non-JSON error body
  }

  if (!res.ok) {
    const errMsg =
      payload &&
      typeof payload === "object" &&
      "error" in payload &&
      typeof (payload as { error?: unknown }).error === "string"
        ? (payload as { error: string }).error
        : `伺服器回應錯誤 (${res.status})`;
    throw new ApiRequestError(res.status, errMsg);
  }

  return payload as T;
}

export type FetchInventoryResult =
  | { unchanged: true; version: number }
  | { unchanged: false; state: InventoryState };

/**
 * Client repository boundary:
 * - Provides deterministic initial snapshot for instant first paint.
 * - Routes all reads and writes through the Express backend /api/* endpoints
 *   so multiple devices share live inventory state.
 */
export const inventoryRepository = {
  getInitialSnapshot(): InventorySnapshot {
    return {
      version: 0,
      updatedAt: new Date().toISOString(),
      skus: SEED_SKUS.map((sku) => ({ ...sku })),
      soaks: SEED_SOAKS.map((batch) => ({ ...batch })),
      counts: SEED_COUNTS.map((count) => ({
        ...count,
        items: count.items.map((item) => ({ ...item })),
      })),
      intakes: SEED_INTAKES.map((intake) => ({
        ...intake,
        lines: intake.lines.map((line) => ({ ...line })),
      })),
      monthlyUsage: SEED_MONTHLY_USAGE.map((point) => ({ ...point })),
      suppliers: [...DEMO_SUPPLIERS],
    };
  },

  async fetchInventory(sinceVersion?: number): Promise<FetchInventoryResult> {
    const query =
      typeof sinceVersion === "number" && sinceVersion > 0
        ? `?sinceVersion=${encodeURIComponent(String(sinceVersion))}`
        : "";
    const res = await fetch(`/api/inventory${query}`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    const data = await parseJsonResponse<
      { unchanged: true; version: number } | InventoryState
    >(res);

    if ("unchanged" in data && data.unchanged) {
      return { unchanged: true, version: data.version };
    }
    return { unchanged: false, state: data as InventoryState };
  },

  async createSku(
    input: CreateSkuRequest
  ): Promise<{ sku: Sku; version: number }> {
    const res = await fetch("/api/skus", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return parseJsonResponse<{ sku: Sku; version: number }>(res);
  },

  async addIntake(
    input: CreateIntakeRequest
  ): Promise<{
    intake: Intake;
    skus: Sku[];
    counts: StockCount[];
    version: number;
  }> {
    const res = await fetch("/api/intakes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return parseJsonResponse<{
      intake: Intake;
      skus: Sku[];
      counts: StockCount[];
      version: number;
    }>(res);
  },

  async startSoak(
    skuId: string,
    dryWeight: number
  ): Promise<{ batch: SoakBatch; version: number }> {
    const res = await fetch("/api/soaks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ skuId, dryWeight }),
    });
    return parseJsonResponse<{ batch: SoakBatch; version: number }>(res);
  },

  async finishSoak(
    batchId: string,
    wetWeight: number
  ): Promise<{
    batch: SoakBatch;
    yieldRate: number | null;
    isAbnormal: boolean;
    version: number;
  }> {
    const res = await fetch(`/api/soaks/${encodeURIComponent(batchId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wetWeight }),
    });
    return parseJsonResponse<{
      batch: SoakBatch;
      yieldRate: number | null;
      isAbnormal: boolean;
      version: number;
    }>(res);
  },

  async submitStockCount(
    items: StockCountItem[],
    date?: string
  ): Promise<{
    count: StockCount;
    totalVariance: number;
    version: number;
  }> {
    const res = await fetch("/api/counts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, ...(date ? { date } : {}) }),
    });
    return parseJsonResponse<{
      count: StockCount;
      totalVariance: number;
      version: number;
    }>(res);
  },

  async resetDemoData(passcode: string): Promise<InventoryState> {
    const headers: Record<string, string> = {};
    if (passcode) {
      headers["x-demo-passcode"] = passcode;
    }
    const res = await fetch("/api/demo/reset", {
      method: "POST",
      headers,
    });
    return parseJsonResponse<InventoryState>(res);
  },
};
