import { create } from "zustand";
import { persist } from "zustand/middleware";
import { round2 } from "./calc";
import { ApiRequestError, inventoryRepository } from "./data/repository";
import { todayIsoHK } from "./date";
import type {
  AuthUser,
  Intake,
  IntakeLine,
  MonthlyUsagePoint,
  NewSkuInput,
  Sku,
  SoakBatch,
  StockCount,
  StockCountItem,
  UpdateSkuRequest,
} from "./schemas";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export interface AuthActionResult {
  ok: boolean;
  error?: string;
}

export interface InventoryStoreState {
  version: number;
  storage: "postgres" | "memory-seed";
  skus: Sku[];
  soaks: SoakBatch[];
  counts: StockCount[];
  intakes: Intake[];
  monthlyUsage: MonthlyUsagePoint[];
  suppliers: string[];

  authStatus: AuthStatus;
  currentUser: AuthUser | null;
  needsSetup: boolean;
  authNotice: string | null;
  toastMessage: string | null;
  fallbackNotice: string | null;
  isSyncing: boolean;

  checkAuth: () => Promise<void>;
  login: (username: string, password: string) => Promise<AuthActionResult>;
  claimDemoCredentials: (
    username: string,
    password: string
  ) => Promise<AuthActionResult>;
  logout: () => Promise<void>;
  handleSessionExpired: (notice?: string) => void;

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
  updateSku: (skuId: string, patch: UpdateSkuRequest) => Promise<Sku>;
  startSoak: (skuId: string, dryWeight: number) => Promise<SoakBatch | null>;
  finishSoak: (batchId: string, wetWeight: number) => Promise<boolean>;
  submitStockCount: (
    items: StockCountItem[],
    date?: string,
    syncTheoretical?: boolean
  ) => Promise<StockCount>;
  resetDemoData: (confirmLiveReset?: boolean) => Promise<boolean>;

  showToast: (message: string) => void;
  clearToast: () => void;
  setFallbackNotice: (notice: string | null) => void;
}

const PERSIST_STORAGE_KEY = "farmhouse-inventory-v3";
const initialSnapshot = inventoryRepository.getInitialSnapshot();

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight = false;
let mutationEpoch = 0;

function clearPersistedInventoryCache(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PERSIST_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

function cleanInventorySlice() {
  const snap = inventoryRepository.getInitialSnapshot();
  return {
    version: snap.version,
    storage: snap.storage ?? ("memory-seed" as const),
    skus: snap.skus,
    soaks: snap.soaks,
    counts: snap.counts,
    intakes: snap.intakes,
    monthlyUsage: snap.monthlyUsage,
    suppliers: snap.suppliers,
  };
}

export const useInventoryStore = create<InventoryStoreState>()(
  persist(
    (set, get) => ({
      version: initialSnapshot.version,
      storage: initialSnapshot.storage ?? "memory-seed",
      skus: initialSnapshot.skus,
      soaks: initialSnapshot.soaks,
      counts: initialSnapshot.counts,
      intakes: initialSnapshot.intakes,
      monthlyUsage: initialSnapshot.monthlyUsage,
      suppliers: initialSnapshot.suppliers,

      authStatus: "loading",
      currentUser: null,
      needsSetup: false,
      authNotice: null,
      toastMessage: null,
      fallbackNotice: null,
      isSyncing: false,

      checkAuth: async () => {
        try {
          const me = await inventoryRepository.fetchAuthMe();
          if (me.authenticated) {
            set({
              authStatus: "authenticated",
              currentUser: me.user,
              needsSetup: false,
              authNotice: null,
            });
            void get().syncFromServer({ force: true });
            return;
          }

          clearPersistedInventoryCache();
          set({
            ...cleanInventorySlice(),
            authStatus: "unauthenticated",
            currentUser: null,
            needsSetup: me.needsSetup,
          });
        } catch {
          set({
            authStatus: "unauthenticated",
            currentUser: null,
            needsSetup: false,
            authNotice: "未能連接伺服器驗證登入狀態，請稍後再試",
          });
        }
      },

      login: async (username, password) => {
        try {
          const { user } = await inventoryRepository.login(username, password);
          mutationEpoch += 1;
          set({
            authStatus: "authenticated",
            currentUser: user,
            needsSetup: false,
            authNotice: null,
            fallbackNotice: null,
          });
          await get().syncFromServer({ force: true });
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : "登入失敗，請稍後再試",
          };
        }
      },

      claimDemoCredentials: async (username, password) => {
        try {
          const { user } = await inventoryRepository.claimDemoCredentials(
            username,
            password
          );
          mutationEpoch += 1;
          set({
            authStatus: "authenticated",
            currentUser: user,
            needsSetup: false,
            authNotice: null,
            fallbackNotice: null,
          });
          await get().syncFromServer({ force: true });
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error:
              err instanceof Error ? err.message : "設定登入憑證失敗，請稍後再試",
          };
        }
      },

      logout: async () => {
        try {
          await inventoryRepository.logout();
        } catch {
          // Proceed with local sign-out even if network request fails
        }
        if (toastTimer) {
          clearTimeout(toastTimer);
          toastTimer = null;
        }
        mutationEpoch += 1;
        clearPersistedInventoryCache();
        set({
          ...cleanInventorySlice(),
          authStatus: "unauthenticated",
          currentUser: null,
          needsSetup: false,
          authNotice: null,
          toastMessage: null,
          fallbackNotice: null,
        });
      },

      handleSessionExpired: (notice = "登入已逾時，請重新登入") => {
        if (toastTimer) {
          clearTimeout(toastTimer);
          toastTimer = null;
        }
        mutationEpoch += 1;
        clearPersistedInventoryCache();
        set({
          ...cleanInventorySlice(),
          authStatus: "unauthenticated",
          currentUser: null,
          authNotice: notice,
          toastMessage: null,
          fallbackNotice: null,
        });
      },

      syncFromServer: async (opts) => {
        if (get().authStatus !== "authenticated") return;
        if (syncInFlight) return;
        syncInFlight = true;
        const startEpoch = mutationEpoch;
        set({ isSyncing: true });
        try {
          const since = opts?.force ? undefined : get().version;
          const result = await inventoryRepository.fetchInventory(since);
          if (startEpoch !== mutationEpoch || get().authStatus !== "authenticated") {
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
              storage: state.storage ?? "memory-seed",
              skus: state.skus,
              soaks: state.soaks,
              counts: state.counts,
              intakes: state.intakes,
              monthlyUsage: state.monthlyUsage,
              suppliers: state.suppliers,
            });
          }
        } catch (err) {
          if (err instanceof ApiRequestError && err.status === 401) {
            get().handleSessionExpired("登入已逾時，請重新登入");
          }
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
              unitPrice: round2(l.unitPrice),
              confidence: l.confidence,
              ...(matchedSku
                ? {
                    skuSnapshot: {
                      itemCode: matchedSku.itemCode,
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

        try {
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
        } catch (err) {
          if (err instanceof ApiRequestError && err.status === 401) {
            get().handleSessionExpired("登入已逾時，請重新登入");
          }
          throw err;
        }
      },

      createSku: async (input) => {
        try {
          const res = await inventoryRepository.createSku({
            itemCode: input.itemCode?.trim() || undefined,
            name: input.name.trim(),
            category: input.category,
            unit: input.unit,
            minQty: round2(input.minQty),
            yieldStd: round2(input.yieldStd),
            headCount: input.headCount,
            unitPrice: Math.max(0, round2(input.unitPrice)),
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
        } catch (err) {
          if (err instanceof ApiRequestError && err.status === 401) {
            get().handleSessionExpired("登入已逾時，請重新登入");
          }
          throw err;
        }
      },

      updateSku: async (skuId, patch) => {
        try {
          const res = await inventoryRepository.updateSku(skuId, patch);
          mutationEpoch += 1;
          set((state) => ({
            version: res.version,
            skus: state.skus.map((s) => (s.id === skuId ? res.sku : s)),
          }));
          return res.sku;
        } catch (err) {
          if (err instanceof ApiRequestError && err.status === 401) {
            get().handleSessionExpired("登入已逾時，請重新登入");
          }
          throw err;
        }
      },

      startSoak: async (skuId, dryWeight) => {
        if (!skuId || !Number.isFinite(dryWeight) || dryWeight <= 0) return null;
        try {
          const res = await inventoryRepository.startSoak(skuId, round2(dryWeight));
          mutationEpoch += 1;
          set((state) => ({
            version: res.version,
            soaks: [res.batch, ...state.soaks],
          }));
          return res.batch;
        } catch (err) {
          if (err instanceof ApiRequestError && err.status === 401) {
            get().handleSessionExpired("登入已逾時，請重新登入");
          }
          throw err;
        }
      },

      finishSoak: async (batchId, wetWeight) => {
        if (!Number.isFinite(wetWeight) || wetWeight <= 0) return false;
        try {
          const res = await inventoryRepository.finishSoak(batchId, round2(wetWeight));
          mutationEpoch += 1;
          set((state) => ({
            version: res.version,
            soaks: state.soaks.map((b) => (b.id === batchId ? res.batch : b)),
          }));
          return true;
        } catch (err) {
          if (err instanceof ApiRequestError && err.status === 401) {
            get().handleSessionExpired("登入已逾時，請重新登入");
          }
          throw err;
        }
      },

      submitStockCount: async (items, date, syncTheoretical = false) => {
        const sanitized = items
          .filter((item) => Number.isFinite(item.actualQty) && item.actualQty >= 0)
          .map((item) => ({
            skuId: item.skuId,
            actualQty: round2(item.actualQty),
          }));

        try {
          const res = await inventoryRepository.submitStockCount(
            sanitized,
            date || todayIsoHK(),
            syncTheoretical
          );

          mutationEpoch += 1;
          set((state) => ({
            version: res.version,
            skus: res.skus ?? state.skus,
            counts: [res.count, ...state.counts],
          }));

          return res.count;
        } catch (err) {
          if (err instanceof ApiRequestError && err.status === 401) {
            get().handleSessionExpired("登入已逾時，請重新登入");
          }
          throw err;
        }
      },

      resetDemoData: async (confirmLiveReset = false) => {
        try {
          const fresh = await inventoryRepository.resetDemoData(confirmLiveReset);
          mutationEpoch += 1;
          set({
            version: fresh.version,
            storage: fresh.storage ?? "memory-seed",
            skus: fresh.skus,
            soaks: fresh.soaks,
            counts: fresh.counts,
            intakes: fresh.intakes,
            monthlyUsage: fresh.monthlyUsage,
            suppliers: fresh.suppliers,
            fallbackNotice: null,
          });
          get().showToast("已還原初始 59 個品項清單");
          return true;
        } catch (err) {
          if (err instanceof ApiRequestError && err.status === 401) {
            get().handleSessionExpired("登入已逾時，請重新登入");
            return false;
          }
          if (err instanceof ApiRequestError && err.status === 403) {
            get().showToast("只有經理帳戶可重設初始清單");
            return false;
          }
          get().showToast(
            err instanceof Error ? err.message : "重設初始清單失敗，請稍後再試"
          );
          return false;
        }
      },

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
      name: PERSIST_STORAGE_KEY,
      partialize: (state) => ({
        version: state.version,
        storage: state.storage,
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
