import {
  DEMO_SUPPLIERS,
  SEED_COUNTS,
  SEED_INTAKES,
  SEED_MONTHLY_USAGE,
  SEED_SKUS,
  SEED_SOAKS,
} from "./seed";
import type {
  AuthUser,
  CreateIntakeRequest,
  CreateSkuRequest,
  Intake,
  InventoryState,
  MonthlyUsagePoint,
  Sku,
  SoakBatch,
  StockCount,
  StockCountItem,
  UpdateSkuRequest,
} from "../schemas";

export interface InventorySnapshot {
  version: number;
  updatedAt: string;
  storage?: "postgres" | "memory-seed";
  skus: Sku[];
  soaks: SoakBatch[];
  counts: StockCount[];
  intakes: Intake[];
  monthlyUsage: MonthlyUsagePoint[];
  suppliers: string[];
}

export type AuthMeResponse =
  | { authenticated: true; user: AuthUser; needsSetup: false }
  | { authenticated: false; user: null; needsSetup: boolean };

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

const MUTATION_HEADERS = {
  "Content-Type": "application/json",
  "X-Requested-With": "fetch",
} as const;

export const inventoryRepository = {
  getInitialSnapshot(): InventorySnapshot {
    return {
      version: 0,
      updatedAt: new Date().toISOString(),
      storage: "memory-seed",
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

  async fetchAuthMe(): Promise<AuthMeResponse> {
    const res = await fetch("/api/auth/me", {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    return parseJsonResponse<AuthMeResponse>(res);
  },

  async login(username: string, password: string): Promise<{ user: AuthUser }> {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      credentials: "same-origin",
      headers: MUTATION_HEADERS,
      body: JSON.stringify({ username, password }),
    });
    return parseJsonResponse<{ user: AuthUser }>(res);
  },

  async claimDemoCredentials(
    username: string,
    password: string
  ): Promise<{ user: AuthUser }> {
    const res = await fetch("/api/auth/setup", {
      method: "POST",
      credentials: "same-origin",
      headers: MUTATION_HEADERS,
      body: JSON.stringify({ username, password }),
    });
    return parseJsonResponse<{ user: AuthUser }>(res);
  },

  async logout(): Promise<void> {
    const res = await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-Requested-With": "fetch" },
    });
    await parseJsonResponse<{ ok: boolean }>(res);
  },

  async fetchInventory(sinceVersion?: number): Promise<FetchInventoryResult> {
    const query =
      typeof sinceVersion === "number" && sinceVersion > 0
        ? `?sinceVersion=${encodeURIComponent(String(sinceVersion))}`
        : "";
    const res = await fetch(`/api/inventory${query}`, {
      method: "GET",
      credentials: "same-origin",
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
      credentials: "same-origin",
      headers: MUTATION_HEADERS,
      body: JSON.stringify(input),
    });
    return parseJsonResponse<{ sku: Sku; version: number }>(res);
  },

  async updateSku(
    skuId: string,
    patch: UpdateSkuRequest
  ): Promise<{ sku: Sku; version: number }> {
    const res = await fetch(`/api/skus/${encodeURIComponent(skuId)}`, {
      method: "PATCH",
      credentials: "same-origin",
      headers: MUTATION_HEADERS,
      body: JSON.stringify(patch),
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
      credentials: "same-origin",
      headers: MUTATION_HEADERS,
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
      credentials: "same-origin",
      headers: MUTATION_HEADERS,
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
      credentials: "same-origin",
      headers: MUTATION_HEADERS,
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
    date?: string,
    syncTheoretical = false
  ): Promise<{
    count: StockCount;
    totalVariance: number;
    skus: Sku[];
    version: number;
  }> {
    const res = await fetch("/api/counts", {
      method: "POST",
      credentials: "same-origin",
      headers: MUTATION_HEADERS,
      body: JSON.stringify({
        items,
        syncTheoretical,
        ...(date ? { date } : {}),
      }),
    });
    return parseJsonResponse<{
      count: StockCount;
      totalVariance: number;
      skus: Sku[];
      version: number;
    }>(res);
  },

  async resetDemoData(confirmLiveReset = false): Promise<InventoryState> {
    const res = await fetch("/api/demo/reset", {
      method: "POST",
      credentials: "same-origin",
      headers: MUTATION_HEADERS,
      body: JSON.stringify({ confirmLiveReset }),
    });
    return parseJsonResponse<InventoryState>(res);
  },
};
