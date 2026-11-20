import { create } from "zustand";
import { persist } from "zustand/middleware";
import { round2 } from "./calc";
import { inventoryRepository } from "./data/repository";
import type {
  Category,
  Intake,
  IntakeLine,
  MonthlyUsagePoint,
  NewSkuInput,
  Sku,
  SoakBatch,
  StockCount,
  StockCountItem,
} from "./schemas";

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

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

export interface InventoryStoreState {
  skus: Sku[];
  soaks: SoakBatch[];
  counts: StockCount[];
  intakes: Intake[];
  monthlyUsage: MonthlyUsagePoint[];

  // Ephemeral / session UI state
  demoPasscode: string;
  passcodeModalOpen: boolean;
  toastMessage: string | null;
  fallbackNotice: string | null;

  // Actions
  addIntake: (payload: {
    supplier: string;
    invoiceNo?: string;
    date: string;
    source: "ocr" | "manual";
    lines: IntakeLine[];
  }) => Intake;
  createSku: (input: NewSkuInput & { unitPrice: number; initialQty?: number }) => Sku;
  startSoak: (skuId: string, dryWeight: number) => SoakBatch | null;
  finishSoak: (batchId: string, wetWeight: number) => void;
  submitStockCount: (items: StockCountItem[], date?: string) => StockCount;
  resetDemoData: () => void;

  setDemoPasscode: (passcode: string) => void;
  setPasscodeModalOpen: (open: boolean) => void;
  showToast: (message: string) => void;
  clearToast: () => void;
  setFallbackNotice: (notice: string | null) => void;
}

const initialSnapshot = inventoryRepository.getInitialSnapshot();

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export const useInventoryStore = create<InventoryStoreState>()(
  persist(
    (set, get) => ({
      skus: initialSnapshot.skus,
      soaks: initialSnapshot.soaks,
      counts: initialSnapshot.counts,
      intakes: initialSnapshot.intakes,
      monthlyUsage: initialSnapshot.monthlyUsage,

      demoPasscode: "",
      passcodeModalOpen: false,
      toastMessage: null,
      fallbackNotice: null,

      addIntake: ({ supplier, invoiceNo, date, source, lines }) => {
        const validLines = lines.filter((l) => l.qty > 0 && l.unitPrice >= 0);
        const total = Math.round(
          validLines.reduce((sum, line) => sum + line.qty * line.unitPrice, 0)
        );
        const newIntake: Intake = {
          id: `intake-${Date.now()}`,
          supplier: supplier.trim() || "未知供應商",
          invoiceNo: invoiceNo?.trim() || undefined,
          date: date || todayIso(),
          source,
          lines: validLines,
          total,
        };

        set((state) => {
          const updatedSkus = state.skus.map((sku) => {
            const matching = validLines.filter((line) => line.skuId === sku.id);
            if (matching.length === 0) return sku;
            const addedQty = matching.reduce((acc, line) => acc + line.qty, 0);
            const latestPrice = matching[matching.length - 1].unitPrice;
            return {
              ...sku,
              theoreticalQty: round2(sku.theoreticalQty + addedQty),
              unitPrice: latestPrice > 0 ? latestPrice : sku.unitPrice,
            };
          });

          const updatedCounts =
            state.counts.length > 0
              ? [
                  {
                    ...state.counts[0],
                    items: state.counts[0].items.map((item) => {
                      const addedQty = validLines
                        .filter((line) => line.skuId === item.skuId)
                        .reduce((acc, line) => acc + line.qty, 0);
                      if (addedQty <= 0) return item;
                      return {
                        ...item,
                        actualQty: round2(item.actualQty + addedQty),
                      };
                    }),
                  },
                  ...state.counts.slice(1),
                ]
              : state.counts;

          return {
            skus: updatedSkus,
            counts: updatedCounts,
            intakes: [newIntake, ...state.intakes],
          };
        });

        return newIntake;
      },

      createSku: (input) => {
        const id = `sku-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const created: Sku = {
          id,
          name: input.name.trim(),
          category: input.category,
          unit: input.unit,
          unitPrice: Math.max(0, Math.round(input.unitPrice)),
          theoreticalQty: round2(input.initialQty ?? 0),
          minQty: round2(input.minQty),
          yieldStd: round2(input.yieldStd),
          headCount: input.headCount,
        };

        set((state) => ({
          skus: [...state.skus, created],
        }));

        return created;
      },

      startSoak: (skuId, dryWeight) => {
        const sku = get().skus.find((item) => item.id === skuId);
        if (!sku || !Number.isFinite(dryWeight) || dryWeight <= 0) return null;

        const now = new Date();
        const mmdd = `${String(now.getMonth() + 1).padStart(2, "0")}${String(
          now.getDate()
        ).padStart(2, "0")}`;
        const existingSameDay = get().soaks.filter((b) =>
          b.batchNo.startsWith(`${categoryPrefix(sku.category)}-${mmdd}`)
        ).length;
        const suffix = existingSameDay > 0 ? `-${existingSameDay + 1}` : "";
        const batch: SoakBatch = {
          id: `soak-${Date.now()}`,
          skuId: sku.id,
          batchNo: `${categoryPrefix(sku.category)}-${mmdd}${suffix}`,
          dryWeight: round2(dryWeight),
          wetWeight: null,
          startedAt: todayIso(),
        };

        set((state) => ({
          soaks: [batch, ...state.soaks],
        }));

        return batch;
      },

      finishSoak: (batchId, wetWeight) => {
        if (!Number.isFinite(wetWeight) || wetWeight <= 0) return;
        set((state) => ({
          soaks: state.soaks.map((batch) =>
            batch.id === batchId
              ? {
                  ...batch,
                  wetWeight: round2(wetWeight),
                  finishedAt: todayIso(),
                }
              : batch
          ),
        }));
      },

      submitStockCount: (items, date) => {
        const sanitized = items
          .filter((item) => Number.isFinite(item.actualQty) && item.actualQty >= 0)
          .map((item) => ({
            skuId: item.skuId,
            actualQty: round2(item.actualQty),
          }));

        const record: StockCount = {
          id: `count-${Date.now()}`,
          date: date || todayIso(),
          items: sanitized,
        };

        set((state) => ({
          counts: [record, ...state.counts],
        }));

        return record;
      },

      resetDemoData: () => {
        const fresh = inventoryRepository.getInitialSnapshot();
        set({
          skus: fresh.skus,
          soaks: fresh.soaks,
          counts: fresh.counts,
          intakes: fresh.intakes,
          monthlyUsage: fresh.monthlyUsage,
          fallbackNotice: null,
        });
        get().showToast("已還原全部示範數據");
      },

      setDemoPasscode: (passcode) => set({ demoPasscode: passcode.trim() }),
      setPasscodeModalOpen: (open) => set({ passcodeModalOpen: open }),

      showToast: (message) => {
        if (toastTimer) clearTimeout(toastTimer);
        set({ toastMessage: message });
        toastTimer = setTimeout(() => {
          set({ toastMessage: null });
          toastTimer = null;
        }, 3200);
      },

      clearToast: () => {
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = null;
        set({ toastMessage: null });
      },

      setFallbackNotice: (notice) => set({ fallbackNotice: notice }),
    }),
    {
      name: "farmhouse-inventory-v1",
      partialize: (state) => ({
        skus: state.skus,
        soaks: state.soaks,
        counts: state.counts,
        intakes: state.intakes,
        monthlyUsage: state.monthlyUsage,
        demoPasscode: state.demoPasscode,
      }),
    }
  )
);
