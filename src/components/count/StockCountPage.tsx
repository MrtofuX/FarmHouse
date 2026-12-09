import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Droplets,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  formatSignedHKD,
  formatSignedWeight,
  formatWeight,
  varianceQty,
  varianceValue,
} from "../../lib/calc";
import type { AppRoute } from "../../lib/router";
import {
  ACCOUNT_CATEGORY_GROUPS,
  CATEGORIES,
  CATEGORY_META,
  CORE_STOCK_CATEGORIES,
} from "../../lib/schemas";
import type { Category, Sku } from "../../lib/schemas";
import { useInventoryStore } from "../../lib/store";
import { PageHeader } from "../ui/PageHeader";
import { SectionLabel } from "../ui/SectionLabel";

type CategoryFilter = "全部" | Category;
type SortDir = "none" | "asc" | "desc";

interface CountRow {
  sku: Sku;
  actual: number;
  diffQty: number;
  diffVal: number;
  touched: boolean;
}

interface StockCountPageProps {
  onNavigate: (route: AppRoute) => void;
}

export function StockCountPage({ onNavigate }: StockCountPageProps) {
  const skus = useInventoryStore((s) => s.skus);
  const counts = useInventoryStore((s) => s.counts);
  const soaks = useInventoryStore((s) => s.soaks);
  const submitStockCount = useInventoryStore((s) => s.submitStockCount);
  const showToast = useInventoryStore((s) => s.showToast);

  const latestCount = counts[0];
  const inProgressSoakCount = useMemo(
    () => soaks.filter((b) => b.wetWeight === null).length,
    [soaks]
  );

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("全部");
  const [search, setSearch] = useState("");
  const [onlyVariance, setOnlyVariance] = useState(false);
  const [sortDir, setSortDir] = useState<SortDir>("none");
  const [collapsedCategories, setCollapsedCategories] = useState<
    Record<string, boolean>
  >({});
  const [touchedIds, setTouchedIds] = useState<Record<string, boolean>>({});
  const [syncTheoretical, setSyncTheoretical] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const lastCountSigRef = useRef<string>(
    `${latestCount?.id ?? "none"}:${latestCount?.items.length ?? 0}`
  );

  // Local editable map of skuId -> string value for smooth numeric typing across all 11 categories
  const [drafts, setDrafts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    const latestMap = new Map(
      latestCount?.items.map((i) => [i.skuId, i.actualQty]) ?? []
    );
    for (const sku of skus) {
      const val = latestMap.has(sku.id)
        ? latestMap.get(sku.id)!
        : sku.theoreticalQty;
      map[sku.id] = val.toFixed(1);
    }
    return map;
  });

  useEffect(() => {
    const latestMap = new Map(
      latestCount?.items.map((i) => [i.skuId, i.actualQty]) ?? []
    );
    const nextSig = `${latestCount?.id ?? "none"}:${latestCount?.items.length ?? 0}`;
    const countChanged = nextSig !== lastCountSigRef.current;
    lastCountSigRef.current = nextSig;

    setDrafts((prev) => {
      const next: Record<string, string> = {};
      for (const sku of skus) {
        if (!countChanged && prev[sku.id] !== undefined) {
          next[sku.id] = prev[sku.id];
        } else {
          const val = latestMap.has(sku.id)
            ? latestMap.get(sku.id)!
            : sku.theoreticalQty;
          next[sku.id] = val.toFixed(1);
        }
      }
      return next;
    });
    if (countChanged) {
      setTouchedIds({});
    }
  }, [skus, latestCount]);

  const allRows: CountRow[] = useMemo(() => {
    return skus.map((sku) => {
      const raw = drafts[sku.id];
      const parsed =
        raw !== undefined && raw !== "" ? Number(raw) : sku.theoreticalQty;
      const actual =
        Number.isFinite(parsed) && parsed >= 0 ? parsed : sku.theoreticalQty;
      const diffQty = varianceQty(sku, actual);
      const diffVal = varianceValue(sku, actual);
      return {
        sku,
        actual,
        diffQty,
        diffVal,
        touched: Boolean(touchedIds[sku.id]),
      };
    });
  }, [skus, drafts, touchedIds]);

  const categoryStats = useMemo(() => {
    const map = new Map<
      Category,
      { total: number; touched: number; varianceCount: number; varianceHkd: number }
    >();
    for (const cat of CATEGORIES) {
      map.set(cat, { total: 0, touched: 0, varianceCount: 0, varianceHkd: 0 });
    }
    for (const row of allRows) {
      const stat = map.get(row.sku.category);
      if (stat) {
        stat.total += 1;
        if (row.touched) stat.touched += 1;
        if (Math.abs(row.diffQty) > 1e-6) stat.varianceCount += 1;
        stat.varianceHkd += row.diffVal;
      }
    }
    return map;
  }, [allRows]);

  const visibleAccountGroups = useMemo(() => {
    const coreSet = new Set<string>(CORE_STOCK_CATEGORIES);
    return ACCOUNT_CATEGORY_GROUPS.map((group) => ({
      ...group,
      categories: group.categories.filter(
        (cat) => coreSet.has(cat) || (categoryStats.get(cat)?.total ?? 0) > 0
      ),
    })).filter((group) => group.categories.length > 0);
  }, [categoryStats]);

  const activeCategoryCount = useMemo(
    () => visibleAccountGroups.reduce((sum, g) => sum + g.categories.length, 0),
    [visibleAccountGroups]
  );

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = allRows.filter((row) => {
      if (categoryFilter !== "全部" && row.sku.category !== categoryFilter) {
        return false;
      }
      if (onlyVariance && Math.abs(row.diffQty) < 1e-6) {
        return false;
      }
      if (q) {
        const hay =
          `${row.sku.itemCode} ${row.sku.name} ${row.sku.category} ${row.sku.typeNameEn}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortDir === "asc") {
      return [...filtered].sort((a, b) => a.diffVal - b.diffVal);
    }
    if (sortDir === "desc") {
      return [...filtered].sort((a, b) => b.diffVal - a.diffVal);
    }
    return filtered;
  }, [allRows, categoryFilter, onlyVariance, search, sortDir]);

  // Group visible rows by the 11 canonical categories when viewing "全部"
  const groupedSections = useMemo(() => {
    const groups: {
      category: Category;
      rows: CountRow[];
      varianceHkd: number;
      varianceCount: number;
    }[] = [];

    for (const cat of CATEGORIES) {
      const catRows = visibleRows.filter((r) => r.sku.category === cat);
      if (catRows.length > 0) {
        groups.push({
          category: cat,
          rows: catRows,
          varianceHkd: catRows.reduce((s, r) => s + r.diffVal, 0),
          varianceCount: catRows.filter((r) => Math.abs(r.diffQty) > 1e-6).length,
        });
      }
    }
    return groups;
  }, [visibleRows]);

  const totalAllVariance = useMemo(
    () => allRows.reduce((sum, r) => sum + r.diffVal, 0),
    [allRows]
  );
  const totalVarianceCount = useMemo(
    () => allRows.filter((r) => Math.abs(r.diffQty) > 1e-6).length,
    [allRows]
  );
  const totalTouchedCount = useMemo(
    () => allRows.filter((r) => r.touched).length,
    [allRows]
  );

  const handleDraftChange = (skuId: string, value: string) => {
    setDrafts((prev) => ({ ...prev, [skuId]: value }));
    setTouchedIds((prev) => ({ ...prev, [skuId]: true }));
  };

  const handleFillTheoreticalVisible = () => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const row of visibleRows) {
        next[row.sku.id] = row.sku.theoreticalQty.toFixed(1);
      }
      return next;
    });
    setTouchedIds((prev) => {
      const next = { ...prev };
      for (const row of visibleRows) {
        next[row.sku.id] = true;
      }
      return next;
    });
    showToast(
      `已為目前顯示的 ${visibleRows.length} 個品項填入帳面數量`
    );
  };

  const handleToggleSort = () => {
    setSortDir((prev) =>
      prev === "none" ? "asc" : prev === "asc" ? "desc" : "none"
    );
  };

  const toggleGroupCollapse = (cat: Category) => {
    setCollapsedCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const items = skus.map((sku) => {
        const raw = drafts[sku.id];
        const parsed =
          raw !== undefined && raw !== "" ? Number(raw) : sku.theoreticalQty;
        const actualQty =
          Number.isFinite(parsed) && parsed >= 0 ? parsed : sku.theoreticalQty;
        return { skuId: sku.id, actualQty };
      });
      await submitStockCount(items, undefined, syncTheoretical);
      showToast(
        syncTheoretical
          ? "已提交盤點並同步更新帳面庫存"
          : `已提交盤點紀錄，全場差異合計 ${formatSignedHKD(totalAllVariance)}`
      );
      setTouchedIds({});
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "提交盤點失敗，請稍後再試"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const varianceTextClass = (val: number) =>
    val > 0 ? "text-[#253b33]" : val < 0 ? "text-red-800" : "text-stone-500";

  const renderDesktopTable = (sectionRows: CountRow[]) => (
    <table className="w-full text-sm border-collapse">
      <thead>
        <tr className="border-b border-stone-200 bg-[#f8f6f0] text-xs text-stone-600">
          <th className="text-left font-medium px-3.5 py-2.5 whitespace-nowrap w-40">
            貨品編號
          </th>
          <th className="text-left font-medium px-3.5 py-2.5">品項名稱</th>
          <th className="text-right font-medium px-3.5 py-2.5 whitespace-nowrap">
            帳面庫存
          </th>
          <th className="text-right font-medium px-3.5 py-2.5 w-36 whitespace-nowrap">
            實盤數量
          </th>
          <th className="text-right font-medium px-3.5 py-2.5 whitespace-nowrap">
            差異量
          </th>
          <th className="text-right font-medium px-3.5 py-2.5 whitespace-nowrap">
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
        {sectionRows.map(({ sku, diffQty, diffVal }) => (
          <tr key={sku.id} className="hover:bg-stone-50/70">
            <td className="px-3.5 py-2.5 font-mono text-xs text-stone-500 whitespace-nowrap">
              {sku.itemCode}
            </td>
            <td className="px-3.5 py-2.5">
              <div className="font-medium text-stone-900">{sku.name}</div>
              {sku.unitPrice === 0 && (
                <div className="text-[11px] text-amber-700">未填單價（差異金額暫計 $0）</div>
              )}
            </td>
            <td className="px-3.5 py-2.5 text-right text-stone-600 tabular-nums whitespace-nowrap">
              {formatWeight(sku.theoreticalQty)} {sku.unit}
            </td>
            <td className="px-3.5 py-2 text-right">
              <input
                aria-label={`${sku.name} 實盤數量`}
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                placeholder={sku.theoreticalQty.toFixed(1)}
                value={drafts[sku.id] ?? ""}
                onChange={(e) => handleDraftChange(sku.id, e.target.value)}
                className="w-28 px-2.5 py-1.5 text-right text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
              />
            </td>
            <td
              className={`px-3.5 py-2.5 text-right font-medium tabular-nums whitespace-nowrap ${varianceTextClass(
                diffQty
              )}`}
            >
              {formatSignedWeight(diffQty)} {sku.unit}
            </td>
            <td
              className={`px-3.5 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap ${varianceTextClass(
                diffVal
              )}`}
            >
              {formatSignedHKD(diffVal)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  const renderMobileCards = (sectionRows: CountRow[]) => (
    <div className="divide-y divide-stone-200">
      {sectionRows.map(({ sku, diffQty, diffVal }) => (
        <div key={sku.id} className="px-4 py-3.5 space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-mono text-stone-500">
                {sku.itemCode}
              </div>
              <div className="text-sm font-semibold text-stone-900">
                {sku.name}
              </div>
            </div>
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
              帳面 {formatWeight(sku.theoreticalQty)} {sku.unit} · 差異{" "}
              <span className={varianceTextClass(diffQty)}>
                {formatSignedWeight(diffQty)} {sku.unit}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <label
                htmlFor={`mob-count-${sku.id}`}
                className="text-xs text-stone-500"
              >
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
                onChange={(e) => handleDraftChange(sku.id, e.target.value)}
                className="w-24 min-h-[44px] px-2.5 py-2 text-base text-right bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
              />
            </div>
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="實物盤點"
        subtitle={`涵蓋 ${activeCategoryCount} 類貨品共 ${skus.length} 個品項 · 按會計科目分區盤點，即時核算差異量與港幣金額${
          latestCount ? ` · 上次盤點 ${latestCount.date}` : ""
        }`}
        action={
          <button
            type="button"
            onClick={() => onNavigate("/soak")}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-white hover:bg-stone-100 text-[#253b33] border border-[#253b33] rounded-sm transition-colors whitespace-nowrap"
          >
            <Droplets className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {inProgressSoakCount > 0
                ? `浸發管理（浸發中 ${inProgressSoakCount}）`
                : "浸發管理"}
            </span>
            <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </button>
        }
      />

      {/* GL-Grouped 11-Type Selector & Controls */}
      <section
        aria-label="11類貨品分區篩選"
        className="bg-white border border-stone-200 rounded-sm p-4 space-y-4"
      >
        {/* Top Row: All Button + Progress + Search + Quick Actions */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCategoryFilter("全部")}
              aria-pressed={categoryFilter === "全部"}
              className={`px-3.5 py-2 text-sm font-medium rounded-sm transition-colors whitespace-nowrap tabular-nums ${
                categoryFilter === "全部"
                  ? "bg-[#253b33] text-white"
                  : "bg-stone-100 text-stone-800 hover:bg-stone-200"
              }`}
            >
              全部品項 ({skus.length})
            </button>

            <button
              type="button"
              onClick={() => setOnlyVariance((prev) => !prev)}
              aria-pressed={onlyVariance}
              className={`px-3 py-2 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap tabular-nums ${
                onlyVariance
                  ? "bg-red-50 text-red-800 border-red-300"
                  : "bg-white text-stone-700 border-stone-300 hover:bg-stone-50"
              }`}
            >
              只看有差異 ({totalVarianceCount})
            </button>

            <button
              type="button"
              onClick={handleFillTheoreticalVisible}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-white hover:bg-stone-50 border border-stone-300 rounded-sm transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>填入帳面數量</span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative flex-1 sm:w-64">
              <label htmlFor="count-search" className="sr-only">
                搜尋盤點品項
              </label>
              <Search
                className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="count-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜尋貨品編號或名稱…"
                className="w-full pl-9 pr-8 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900 placeholder:text-stone-400"
              />
              {search && (
                <button
                  type="button"
                  aria-label="清除搜尋"
                  onClick={() => setSearch("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* GL Account Groups housing stock types */}
        <div className="space-y-3 pt-3 border-t border-stone-200">
          {visibleAccountGroups.map((group) => (
            <div
              key={group.accountId}
              className="flex flex-col sm:flex-row sm:items-center gap-2"
            >
              <div className="text-xs font-medium text-stone-500 sm:w-32 shrink-0 whitespace-nowrap tabular-nums">
                {group.shortLabel}
              </div>
              <div
                role="tablist"
                aria-label={group.shortLabel}
                className="flex flex-wrap items-center gap-1.5"
              >
                {group.categories.map((cat) => {
                  const active = categoryFilter === cat;
                  const stat = categoryStats.get(cat);
                  const hasVar = (stat?.varianceCount ?? 0) > 0;
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors whitespace-nowrap tabular-nums ${
                        active
                          ? "bg-[#253b33] text-white border-[#253b33]"
                          : hasVar
                          ? "bg-[#f8f6f0] text-stone-900 border-[#ab8c5c] hover:bg-stone-100"
                          : "bg-white text-stone-700 border-stone-200 hover:bg-stone-100"
                      }`}
                    >
                      <span>{cat}</span>
                      <span
                        className={`ml-1.5 ${
                          active ? "text-[#d6be96]" : "text-stone-400"
                        }`}
                      >
                        {stat?.touched ? `${stat.touched}/` : ""}
                        {stat?.total ?? 0}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Subtle Progress Metadata Line */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100 text-xs text-stone-500 tabular-nums">
          <span>
            本次已核對 {totalTouchedCount} / {skus.length} 項 · 有差異{" "}
            {totalVarianceCount} 項
          </span>
          <span>
            目前顯示：{categoryFilter === "全部" ? "全部 11 類" : categoryFilter}（
            {visibleRows.length} 項）
          </span>
        </div>
      </section>

      {/* Main Content: Grouped Collapsible Sections ("全部") OR Focused Single Category */}
      {visibleRows.length === 0 ? (
        <section className="bg-white border border-stone-200 rounded-sm px-6 py-12 text-center space-y-2">
          <div className="text-sm text-stone-600">
            {onlyVariance
              ? "目前篩選範圍內全部品項帳實相符，並無差異。"
              : "找不到符合搜尋條件的盤點品項。"}
          </div>
          {(onlyVariance || search) && (
            <button
              type="button"
              onClick={() => {
                setOnlyVariance(false);
                setSearch("");
              }}
              className="text-xs font-medium text-[#253b33] underline"
            >
              顯示全部品項
            </button>
          )}
        </section>
      ) : categoryFilter === "全部" ? (
        <div className="space-y-4">
          {groupedSections.map((group) => {
            const isCollapsed = Boolean(collapsedCategories[group.category]);
            const meta = CATEGORY_META[group.category];
            return (
              <section
                key={group.category}
                className="bg-white border border-stone-200 rounded-sm overflow-hidden"
              >
                <button
                  type="button"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleGroupCollapse(group.category)}
                  className="w-full px-4 py-3 bg-[#f8f6f0] hover:bg-stone-100 border-b border-stone-200 flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isCollapsed ? (
                      <ChevronRight
                        className="w-4 h-4 text-stone-500 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronDown
                        className="w-4 h-4 text-stone-500 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className="text-sm font-semibold text-[#253b33] whitespace-nowrap">
                      {group.category}
                    </span>
                    <span className="text-xs text-stone-500 truncate">
                      {meta.typeNameEn} · 科目 {meta.accountId} · {group.rows.length} 項
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 tabular-nums text-xs">
                    {group.varianceCount > 0 && (
                      <span className="text-stone-600">
                        {group.varianceCount} 項差異
                      </span>
                    )}
                    <span
                      className={`font-semibold ${varianceTextClass(
                        group.varianceHkd
                      )}`}
                    >
                      {formatSignedHKD(group.varianceHkd)}
                    </span>
                  </div>
                </button>

                {!isCollapsed && (
                  <>
                    <div className="hidden md:block overflow-x-auto">
                      {renderDesktopTable(group.rows)}
                    </div>
                    <div className="md:hidden">{renderMobileCards(group.rows)}</div>
                  </>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <section className="bg-white border border-stone-200 rounded-sm overflow-hidden">
          <div className="px-4 py-3 bg-[#f8f6f0] border-b border-stone-200 flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-[#253b33]">
              {categoryFilter}
              <span className="ml-2 text-xs font-normal text-stone-500">
                {CATEGORY_META[categoryFilter].typeNameEn} · 科目{" "}
                {CATEGORY_META[categoryFilter].accountId} · 共 {visibleRows.length} 項
              </span>
            </div>
            <span
              className={`text-sm font-semibold tabular-nums ${varianceTextClass(
                visibleRows.reduce((s, r) => s + r.diffVal, 0)
              )}`}
            >
              本類差異{" "}
              {formatSignedHKD(visibleRows.reduce((s, r) => s + r.diffVal, 0))}
            </span>
          </div>
          <div className="hidden md:block overflow-x-auto">
            {renderDesktopTable(visibleRows)}
          </div>
          <div className="md:hidden">{renderMobileCards(visibleRows)}</div>
        </section>
      )}

      {submitError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-sm px-4 py-3 text-sm text-red-800"
        >
          {submitError}
        </div>
      )}

      {/* Variance Summary & Submit Footer */}
      <section className="bg-white border border-stone-200 rounded-sm p-4 md:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-baseline gap-3">
              <span className="text-sm text-stone-600">全場 11 類品項差異合計</span>
              <span
                className={`text-xl font-semibold tabular-nums ${varianceTextClass(
                  totalAllVariance
                )}`}
              >
                {formatSignedHKD(totalAllVariance)}
              </span>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-stone-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={syncTheoretical}
                onChange={(e) => setSyncTheoretical(e.target.checked)}
                className="w-4 h-4 accent-[#253b33] rounded-sm"
              />
              <span>同時將實盤數量更新為帳面庫存（適用於首次開帳盤點）</span>
            </label>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void handleSubmit()}
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] disabled:bg-stone-300 disabled:text-stone-500 text-white rounded-sm transition-colors whitespace-nowrap shrink-0"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>{isSubmitting ? "提交中…" : "提交盤點"}</span>
          </button>
        </div>
      </section>

      {/* Recent Stock Count History */}
      {counts.length > 0 && (
        <section className="bg-white border border-stone-200 rounded-sm">
          <div className="px-4 md:px-5 py-3 border-b border-stone-200 flex items-center justify-between">
            <SectionLabel>歷史盤點紀錄</SectionLabel>
            <span className="text-xs text-stone-500 tabular-nums">
              共 {counts.length} 筆
            </span>
          </div>
          <ul className="divide-y divide-stone-200">
            {counts.slice(0, 5).map((count) => (
              <li
                key={count.id}
                className="px-4 md:px-5 py-3 flex items-center justify-between gap-3 text-sm"
              >
                <span className="font-medium text-stone-900 tabular-nums">
                  {count.date}
                </span>
                <span className="text-xs text-stone-500 tabular-nums">
                  已盤點 {count.items.length} 個品項
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
