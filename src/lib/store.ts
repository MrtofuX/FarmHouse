import { create } from "zustand";
import { persist } from "zustand/middleware";
import { round2 } from "./calc";
import { ApiRequestError, inventoryRepository } from "./data/repository";
import { todayIsoHK } from "./date";
import type {
  Intake,
  IntakeLine,
  MonthlyUsagePoint,
  NewSkuInput,
  Sku,
  SoakBatch,
  StockCount,
  StockCountItem,
} from "./schemas";

export interface InventoryStoreState {
  version: number;
  skus: Sku[];
  soaks: SoakBatch[];
  counts: StockCount[];
  intakes: Intake[];
  monthlyUsage: MonthlyUsagePoint[];
  suppliers: string[];

  // Ephemeral session UI state (kept in JS memory only; never persisted to localStorage)
  demoPasscode: string;
  passcodeModalOpen: boolean;
  toastMessage: string | null;
  fallbackNotice: string | null;
  isSyncing: boolean;

  // Server sync & CRUD actions
  syncFromServer: (opts?: { force?: boolean }) => Promise<void>;
  addIntake: (payload: {
    supplier: string;
    invoiceNo?: string;
    date: string;
    source: "ocr" | "manual";
    lines: IntakeLine[];
  }) => Promise<Intake>;
  createSku: (
    input: NewSkuInput & { unitPrice: number; initialQty?: number }
  ) => Promise<Sku>;
  startSoak: (skuId: string, dryWeight: number) => Promise<SoakBatch | null>;
  finishSoak: (batchId: string, wetWeight: number) => Promise<boolean>;
  submitStockCount: (
    items: StockCountItem[],
    date?: string
  ) => Promise<StockCount>;
  resetDemoData: () => Promise<boolean>;

  setDemoPasscode: (passcode: string) => void;
  setPasscodeModalOpen: (open: boolean) => void;
  showToast: (message: string) => void;
  clearToast: () => void;
  setFallbackNotice: (notice: string | null) => void;
}

const initialSnapshot = inventoryRepository.getInitialSnapshot();

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight = false;
let mutationEpoch = 0;

export const useInventoryStore = create<InventoryStoreState>()(
  persist(
    (set, get) => ({
      version: initialSnapshot.version,
      skus: initialSnapshot.skus,
      soaks: initialSnapshot.soaks,
      counts: initialSnapshot.counts,
      intakes: initialSnapshot.intakes,
      monthlyUsage: initialSnapshot.monthlyUsage,
      suppliers: initialSnapshot.suppliers,

      demoPasscode: "",
      passcodeModalOpen: false,
      toastMessage: null,
      fallbackNotice: null,
      isSyncing: false,

      syncFromServer: async (opts) => {
        if (syncInFlight) return;
        syncInFlight = true;
        const startEpoch = mutationEpoch;
        set({ isSyncing: true });
        try {
          const since = opts?.force ? undefined : get().version;
          const result = await inventoryRepository.fetchInventory(since);
          // Discard stale response if a local mutation ran while this poll was in flight
          if (startEpoch !== mutationEpoch) {
            return;
          }
          if (!result.unchanged) {
            const { state } = result;
            const currentVersion = get().version;
            if (!opts?.force && state.version < currentVersion) {
              return;
            }
            set({
              version: state.version,
              skus: state.skus,
              soaks: state.soaks,
              counts: state.counts,
              intakes: state.intakes,
              monthlyUsage: state.monthlyUsage,
              suppliers: state.suppliers,
            });
          }
        } catch {
          // Keep current cached state cleanly if network blips
        } finally {
          syncInFlight = false;
          set({ isSyncing: false });
        }
      },

      addIntake: async ({ supplier, invoiceNo, date, source, lines }) => {
        const skuById = new Map(get().skus.map((s) => [s.id, s]));
        const validLines = lines
          .filter((l): l is IntakeLine & { skuId: string } =>
            Boolean(l.skuId && l.qty > 0 && l.unitPrice >= 0)
          )
          .map((l) => {
            const matchedSku = skuById.get(l.skuId);
            return {
              skuId: l.skuId,
              rawName: l.rawName,
              qty: round2(l.qty),
              unit: l.unit,
              unitPrice: Math.round(l.unitPrice),
              confidence: l.confidence,
              ...(matchedSku
                ? {
                    skuSnapshot: {
                      name: matchedSku.name,
                      category: matchedSku.category,
                      unit: matchedSku.unit,
                      minQty: matchedSku.minQty,
                      yieldStd: matchedSku.yieldStd,
                      headCount: matchedSku.headCount,
                      unitPrice: matchedSku.unitPrice,
                      initialQty: 0,
                    },
                  }
                : {}),
            };
          });

        const res = await inventoryRepository.addIntake({
          supplier: supplier.trim() || "未知供應商",
          invoiceNo: invoiceNo?.trim() || undefined,
          date: date || todayIsoHK(),
          source,
          lines: validLines,
        });

        mutationEpoch += 1;
        set((state) => ({
          version: res.version,
          skus: res.skus,
          counts: res.counts,
          intakes: [res.intake, ...state.intakes],
        }));

        return res.intake;
      },

      createSku: async (input) => {
        const res = await inventoryRepository.createSku({
          name: input.name.trim(),
          category: input.category,
          unit: input.unit,
          minQty: round2(input.minQty),
          yieldStd: round2(input.yieldStd),
          headCount: input.headCount,
          unitPrice: Math.max(0, Math.round(input.unitPrice)),
          initialQty: round2(input.initialQty ?? 0),
        });

        mutationEpoch += 1;
        set((state) => {
          const nextCounts =
            state.counts.length > 0
              ? [
                  {
                    ...state.counts[0],
                    items: [
                      ...state.counts[0].items,
                      {
                        skuId: res.sku.id,
                        actualQty: res.sku.theoreticalQty,
                      },
                    ],
                  },
                  ...state.counts.slice(1),
                ]
              : state.counts;

          return {
            version: res.version,
            skus: [...state.skus, res.sku],
            counts: nextCounts,
          };
        });

        return res.sku;
      },

      startSoak: async (skuId, dryWeight) => {
        if (!skuId || !Number.isFinite(dryWeight) || dryWeight <= 0) return null;
        const res = await inventoryRepository.startSoak(skuId, round2(dryWeight));
        mutationEpoch += 1;
        set((state) => ({
          version: res.version,
          soaks: [res.batch, ...state.soaks],
        }));
        return res.batch;
      },

      finishSoak: async (batchId, wetWeight) => {
        if (!Number.isFinite(wetWeight) || wetWeight <= 0) return false;
        const res = await inventoryRepository.finishSoak(batchId, round2(wetWeight));
        mutationEpoch += 1;
        set((state) => ({
          version: res.version,
          soaks: state.soaks.map((b) => (b.id === batchId ? res.batch : b)),
        }));
        return true;
      },

      submitStockCount: async (items, date) => {
        const sanitized = items
          .filter((item) => Number.isFinite(item.actualQty) && item.actualQty >= 0)
          .map((item) => ({
            skuId: item.skuId,
            actualQty: round2(item.actualQty),
          }));

        const res = await inventoryRepository.submitStockCount(
          sanitized,
          date || todayIsoHK()
        );

        mutationEpoch += 1;
        set((state) => ({
          version: res.version,
          counts: [res.count, ...state.counts],
        }));

        return res.count;
      },

      resetDemoData: async () => {
        try {
          const fresh = await inventoryRepository.resetDemoData(get().demoPasscode);
          mutationEpoch += 1;
          set({
            version: fresh.version,
            skus: fresh.skus,
            soaks: fresh.soaks,
            counts: fresh.counts,
            intakes: fresh.intakes,
            monthlyUsage: fresh.monthlyUsage,
            suppliers: fresh.suppliers,
            fallbackNotice: null,
          });
          get().showToast("已還原全部示範數據");
          return true;
        } catch (err) {
          if (err instanceof ApiRequestError && err.status === 401) {
            set({ passcodeModalOpen: true });
            get().showToast("請先輸入 Demo 密碼再重設示範數據");
            return false;
          }
          get().showToast(
            err instanceof Error ? err.message : "重設示範數據失敗，請稍後再試"
          );
          return false;
        }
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
      name: "farmhouse-inventory-v2",
      partialize: (state) => ({
        version: state.version,
        skus: state.skus,
        soaks: state.soaks,
        counts: state.counts,
        intakes: state.intakes,
        monthlyUsage: state.monthlyUsage,
        suppliers: state.suppliers,
      }),
    }
  )
);
