import {
  DEMO_SUPPLIERS,
  SEED_COUNTS,
  SEED_INTAKES,
  SEED_MONTHLY_USAGE,
  SEED_SKUS,
  SEED_SOAKS,
} from "./seed";
import type { Intake, MonthlyUsagePoint, Sku, SoakBatch, StockCount } from "../schemas";

export interface InventorySnapshot {
  skus: Sku[];
  soaks: SoakBatch[];
  counts: StockCount[];
  intakes: Intake[];
  monthlyUsage: MonthlyUsagePoint[];
}

/**
 * Repository boundary isolating data source from UI components and state store.
 * Swap these methods for real backend API calls when connecting a production database.
 */
export const inventoryRepository = {
  getInitialSnapshot(): InventorySnapshot {
    return {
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
    };
  },

  getSuppliers(): string[] {
    return [...DEMO_SUPPLIERS];
  },
};
