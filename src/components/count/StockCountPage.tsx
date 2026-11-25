import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpDown, Check } from "lucide-react";
import {
  formatSignedHKD,
  formatSignedWeight,
  formatWeight,
  varianceQty,
  varianceValue,
} from "../../lib/calc";
import { CATEGORIES } from "../../lib/schemas";
import type { Category } from "../../lib/schemas";
import { useInventoryStore } from "../../lib/store";
import { PageHeader } from "../ui/PageHeader";

type CategoryFilter = "全部" | Category;
const FILTER_OPTIONS: CategoryFilter[] = ["全部", ...CATEGORIES];

type SortDir = "none" | "asc" | "desc";

export function StockCountPage() {
  const skus = useInventoryStore((s) => s.skus);
  const counts = useInventoryStore((s) => s.counts);
  const submitStockCount = useInventoryStore((s) => s.submitStockCount);
  const showToast = useInventoryStore((s) => s.showToast);

  const latestCount = counts[0];

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("全部");
  const [sortDir, setSortDir] = useState<SortDir>("none");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const lastCountSigRef = useRef<string>(
    `${latestCount?.id ?? "none"}:${latestCount?.items.length ?? 0}`
  );

  // Local editable map of skuId -> string value for smooth numeric typing
  const [drafts, setDrafts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    const latestMap = new Map(latestCount?.items.map((i) => [i.skuId, i.actualQty]) ?? []);
    for (const sku of skus) {
      const val = latestMap.has(sku.id) ? latestMap.get(sku.id)! : sku.theoreticalQty;
      map[sku.id] = val.toFixed(1);
    }
    return map;
  });

  // Sync newly created SKUs, new submitted counts from other devices, or demo resets into drafts
  useEffect(() => {
    const latestMap = new Map(latestCount?.items.map((i) => [i.skuId, i.actualQty]) ?? []);
    const nextSig = `${latestCount?.id ?? "none"}:${latestCount?.items.length ?? 0}`;
    const countChanged = nextSig !== lastCountSigRef.current;
    lastCountSigRef.current = nextSig;

    setDrafts((prev) => {
      const next: Record<string, string> = {};
      for (const sku of skus) {
        if (!countChanged && prev[sku.id] !== undefined) {
          next[sku.id] = prev[sku.id];
        } else {
          const val = latestMap.has(sku.id) ? latestMap.get(sku.id)! : sku.theoreticalQty;
          next[sku.id] = val.toFixed(1);
        }
      }
      return next;
    });
  }, [skus, latestCount]);

  const rows = useMemo(() => {
    const all = skus.map((sku) => {
      const raw = drafts[sku.id];
      const parsed = raw !== undefined && raw !== "" ? Number(raw) : sku.theoreticalQty;
      const actual = Number.isFinite(parsed) && parsed >= 0 ? parsed : sku.theoreticalQty;
      const diffQty = varianceQty(sku, actual);
      const diffVal = varianceValue(sku, actual);
      return { sku, actual, diffQty, diffVal };
    });

    const filtered =
      categoryFilter === "全部"
        ? all
        : all.filter((r) => r.sku.category === categoryFilter);

    if (sortDir === "asc") {
      return [...filtered].sort((a, b) => a.diffVal - b.diffVal);
    }
    if (sortDir === "desc") {
      return [...filtered].sort((a, b) => b.diffVal - a.diffVal);
    }
    return filtered;
  }, [skus, drafts, categoryFilter, sortDir]);

  const totalAllVariance = useMemo(() => {
    return skus.reduce((sum, sku) => {
      const raw = drafts[sku.id];
      const parsed = raw !== undefined && raw !== "" ? Number(raw) : sku.theoreticalQty;
      const actual = Number.isFinite(parsed) && parsed >= 0 ? parsed : sku.theoreticalQty;
      return sum + varianceValue(sku, actual);
    }, 0);
  }, [skus, drafts]);

  const handleToggleSort = () => {
    setSortDir((prev) => (prev === "none" ? "asc" : prev === "asc" ? "desc" : "none"));
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const items = skus.map((sku) => {
        const raw = drafts[sku.id];
        const parsed = raw !== undefined && raw !== "" ? Number(raw) : sku.theoreticalQty;
        const actualQty = Number.isFinite(parsed) && parsed >= 0 ? parsed : sku.theoreticalQty;
        return { skuId: sku.id, actualQty };
      });
      await submitStockCount(items);
      showToast(`已提交盤點紀錄，差異合計 ${formatSignedHKD(totalAllVariance)}`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "提交盤點失敗，請稍後再試");
    } finally {
      setIsSubmitting(false);
    }
  };

  const varianceTextClass = (val: number) =>
    val > 0 ? "text-[#253b33]" : val < 0 ? "text-red-800" : "text-stone-500";

  return (
    <div className="space-y-6">
      <PageHeader
        title="實物盤點"
        subtitle={`輸入各品項實盤重量，即時核算差異量與港幣差異金額${
          latestCount ? ` · 上次盤點 ${latestCount.date}` : ""
        }`}
      />

      {/* Category Segmented Control */}
      <div
        role="tablist"
        aria-label="乾貨分類篩選"
        className="flex items-center gap-1 p-1 bg-white border border-stone-200 rounded-sm overflow-x-auto"
      >
        {FILTER_OPTIONS.map((option) => {
          const active = categoryFilter === option;
          return (
            <button
              key={option}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCategoryFilter(option)}
              className={`flex-1 min-w-[60px] px-3 py-2 text-sm font-medium rounded-sm transition-colors whitespace-nowrap ${
                active
                  ? "bg-[#253b33] text-white"
                  : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
              }`}
            >
              {option}
            </button>
          );
        })}
      </div>

      {/* Desktop Table (>= 768px) */}
      <section className="hidden md:block bg-white border border-stone-200 rounded-sm overflow-x-auto">
        {rows.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-stone-500">
            此分類暫無品項可供盤點。
          </div>
        ) : (
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-stone-200 bg-[#f8f6f0] text-xs text-stone-600">
                <th className="text-left font-medium px-4 py-3">品項</th>
                <th className="text-left font-medium px-4 py-3">類別</th>
                <th className="text-right font-medium px-4 py-3">理論庫存</th>
                <th className="text-right font-medium px-4 py-3 w-36">實盤數量</th>
                <th className="text-right font-medium px-4 py-3">差異量</th>
                <th className="text-right font-medium px-4 py-3">
                  <button
                    type="button"
                    onClick={handleToggleSort}
                    className="inline-flex items-center gap-1 text-stone-700 hover:text-stone-900 font-medium"
                  >
                    <span>差異金額</span>
                    <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {rows.map(({ sku, diffQty, diffVal }) => (
                <tr key={sku.id} className="hover:bg-stone-50/70">
                  <td className="px-4 py-3 font-medium text-stone-900">{sku.name}</td>
                  <td className="px-4 py-3 text-stone-500">{sku.category}</td>
                  <td className="px-4 py-3 text-right text-stone-600 tabular-nums">
                    {formatWeight(sku.theoreticalQty)} {sku.unit}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <input
                      aria-label={`${sku.name} 實盤數量`}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      placeholder={sku.theoreticalQty.toFixed(1)}
                      value={drafts[sku.id] ?? ""}
                      onChange={(e) =>
                        setDrafts((prev) => ({ ...prev, [sku.id]: e.target.value }))
                      }
                      className="w-28 px-2.5 py-1.5 text-right bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                    />
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-medium tabular-nums ${varianceTextClass(
                      diffQty
                    )}`}
                  >
                    {formatSignedWeight(diffQty)} {sku.unit}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-semibold tabular-nums ${varianceTextClass(
                      diffVal
                    )}`}
                  >
                    {formatSignedHKD(diffVal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Mobile Stacked List (< 768px) */}
      <section className="md:hidden bg-white border border-stone-200 rounded-sm divide-y divide-stone-200">
        {rows.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-stone-500">
            此分類暫無品項可供盤點。
          </div>
        ) : (
          rows.map(({ sku, diffQty, diffVal }) => (
            <div key={sku.id} className="px-4 py-3.5 space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-sm font-semibold text-stone-900">{sku.name}</div>
                <div
                  className={`text-sm font-semibold tabular-nums shrink-0 ${varianceTextClass(
                    diffVal
                  )}`}
                >
                  {formatSignedHKD(diffVal)}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="text-xs text-stone-500 tabular-nums">
                  {sku.category} · 理論 {formatWeight(sku.theoreticalQty)} {sku.unit} · 差異{" "}
                  <span className={varianceTextClass(diffQty)}>
                    {formatSignedWeight(diffQty)} {sku.unit}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <label htmlFor={`mob-count-${sku.id}`} className="text-xs text-stone-500">
                    實盤
                  </label>
                  <input
                    id={`mob-count-${sku.id}`}
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    placeholder={sku.theoreticalQty.toFixed(1)}
                    value={drafts[sku.id] ?? ""}
                    onChange={(e) =>
                      setDrafts((prev) => ({ ...prev, [sku.id]: e.target.value }))
                    }
                    className="w-24 px-2.5 py-1.5 text-right bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                  />
                </div>
              </div>
            </div>
          ))
        )}
      </section>

      {submitError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-sm px-4 py-3 text-sm text-red-800"
        >
          {submitError}
        </div>
      )}

      {/* Variance Summary & Submit Footer */}
      <section className="bg-white border border-stone-200 rounded-sm p-4 md:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-baseline justify-between sm:justify-start sm:gap-4">
          <span className="text-sm text-stone-600">全場品項差異合計</span>
          <span
            className={`text-xl font-semibold tabular-nums ${varianceTextClass(
              totalAllVariance
            )}`}
          >
            {formatSignedHKD(totalAllVariance)}
          </span>
        </div>

        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => void handleSubmit()}
          className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] disabled:bg-stone-300 disabled:text-stone-500 text-white rounded-sm transition-colors"
        >
          <Check className="w-4 h-4" aria-hidden="true" />
          <span>{isSubmitting ? "提交中…" : "提交盤點"}</span>
        </button>
      </section>
    </div>
  );
}
