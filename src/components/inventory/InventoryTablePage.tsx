import { useMemo, useState } from "react";
import {
  ArrowUpDown,
  Check,
  Download,
  Pencil,
  Plus,
  Search,
  X,
} from "lucide-react";
import {
  formatHKD,
  formatWeight,
  isLowStock,
  round2,
  stockValue,
  totalStockValue,
} from "../../lib/calc";
import { todayIsoHK } from "../../lib/date";
import {
  filterAndSortSkus,
  serializeSkusToCsv,
  type InventorySortField,
  type InventoryStatusFilter,
  type SortDirection,
} from "../../lib/inventory-csv";
import {
  ACCOUNT_IDS,
  ACCOUNT_LABELS,
  CATEGORIES,
  CATEGORY_META,
  CORE_STOCK_CATEGORIES,
  UNITS,
} from "../../lib/schemas";
import type { AccountId, Category, Sku, Unit } from "../../lib/schemas";
import { useInventoryStore } from "../../lib/store";
import { PageHeader } from "../ui/PageHeader";

interface RowDraft {
  unit: Unit;
  theoreticalQty: string;
  unitPrice: string;
  minQty: string;
}

export function InventoryTablePage() {
  const skus = useInventoryStore((s) => s.skus);
  const updateSku = useInventoryStore((s) => s.updateSku);
  const createSku = useInventoryStore((s) => s.createSku);
  const showToast = useInventoryStore((s) => s.showToast);

  // Filters & sorting
  const [search, setSearch] = useState("");
  const [accountFilter, setAccountFilter] = useState<"all" | AccountId>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | Category>("all");
  const [statusFilter, setStatusFilter] = useState<InventoryStatusFilter>("all");
  const [sortField, setSortField] = useState<InventorySortField>("itemCode");
  const [sortDir, setSortDir] = useState<SortDirection>("asc");

  // Inline editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<RowDraft | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingRow, setIsSavingRow] = useState(false);

  // Add new item modal state
  const [addOpen, setAddOpen] = useState(false);
  const [newCategory, setNewCategory] = useState<Category>("鮑魚");
  const [newItemCode, setNewItemCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState<Unit>(CATEGORY_META["鮑魚"].defaultUnit);
  const [newQty, setNewQty] = useState("0");
  const [newPrice, setNewPrice] = useState("0");
  const [newMinQty, setNewMinQty] = useState("0");
  const [newYieldStd, setNewYieldStd] = useState(
    String(CATEGORY_META["鮑魚"].defaultYieldStd)
  );
  const [addError, setAddError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const filteredSkus = useMemo(
    () =>
      filterAndSortSkus(skus, {
        search,
        accountId: accountFilter,
        category: categoryFilter,
        status: statusFilter,
        sortField,
        sortDir,
      }),
    [skus, search, accountFilter, categoryFilter, statusFilter, sortField, sortDir]
  );

  const accountCounts = useMemo(() => {
    const map = new Map<AccountId, number>();
    for (const acc of ACCOUNT_IDS) map.set(acc, 0);
    for (const sku of skus) {
      map.set(sku.accountId, (map.get(sku.accountId) ?? 0) + 1);
    }
    return map;
  }, [skus]);

  const categoryCounts = useMemo(() => {
    const map = new Map<Category, number>();
    for (const cat of CATEGORIES) map.set(cat, 0);
    for (const sku of skus) {
      if (accountFilter === "all" || sku.accountId === accountFilter) {
        map.set(sku.category, (map.get(sku.category) ?? 0) + 1);
      }
    }
    return map;
  }, [skus, accountFilter]);

  const filteredTotalValue = useMemo(
    () => totalStockValue(filteredSkus),
    [filteredSkus]
  );
  const pricedCount = useMemo(
    () => filteredSkus.filter((s) => s.unitPrice > 0).length,
    [filteredSkus]
  );
  const unpricedCount = filteredSkus.length - pricedCount;
  const lowCount = useMemo(
    () => filteredSkus.filter(isLowStock).length,
    [filteredSkus]
  );

  const hasActiveFilter =
    search.trim() !== "" ||
    accountFilter !== "all" ||
    categoryFilter !== "all" ||
    statusFilter !== "all";

  const handleSort = (field: InventorySortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(field === "totalValue" || field === "unitPrice" ? "desc" : "asc");
    }
  };

  const handleAccountChange = (nextAccount: "all" | AccountId) => {
    setAccountFilter(nextAccount);
    if (
      nextAccount !== "all" &&
      categoryFilter !== "all" &&
      CATEGORY_META[categoryFilter].accountId !== nextAccount
    ) {
      setCategoryFilter("all");
    }
  };

  const startEditing = (sku: Sku) => {
    setEditingId(sku.id);
    setEditError(null);
    setDraft({
      unit: sku.unit,
      theoreticalQty: String(sku.theoreticalQty),
      unitPrice: String(sku.unitPrice),
      minQty: String(sku.minQty),
    });
  };

  const cancelEditing = () => {
    setEditingId(null);
    setDraft(null);
    setEditError(null);
  };

  const saveEditing = async (sku: Sku) => {
    if (!draft || isSavingRow) return;
    setEditError(null);

    const qty = Number(draft.theoreticalQty);
    const price = Number(draft.unitPrice);
    const minQty = Number(draft.minQty);

    if (!Number.isFinite(qty) || qty < 0) {
      setEditError("現存數量必須為大於或等於 0 的數字");
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setEditError("單價必須為大於或等於 0 的數字");
      return;
    }
    if (!Number.isFinite(minQty) || minQty < 0) {
      setEditError("安全存量必須為大於或等於 0 的數字");
      return;
    }

    setIsSavingRow(true);
    try {
      await updateSku(sku.id, {
        unit: draft.unit,
        theoreticalQty: round2(qty),
        unitPrice: round2(price),
        minQty: round2(minQty),
      });
      setEditingId(null);
      setDraft(null);
      showToast(`已更新「${sku.name}」庫存資料`);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "儲存失敗，請稍後再試");
    } finally {
      setIsSavingRow(false);
    }
  };

  const handleRowKeyDown = (e: React.KeyboardEvent, sku: Sku) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void saveEditing(sku);
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelEditing();
    }
  };

  const handleExportCsv = () => {
    const csvContent = serializeSkusToCsv(filteredSkus);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `farmhouse-stock-${todayIsoHK()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`已匯出 ${filteredSkus.length} 個品項至 CSV 檔案`);
  };

  const handleOpenAddModal = () => {
    const defaultCat = categoryFilter === "all" ? "鮑魚" : categoryFilter;
    setNewCategory(defaultCat);
    setNewUnit(CATEGORY_META[defaultCat].defaultUnit);
    setNewYieldStd(String(CATEGORY_META[defaultCat].defaultYieldStd));
    setNewItemCode("");
    setNewName("");
    setNewQty("0");
    setNewPrice("0");
    setNewMinQty("0");
    setAddError(null);
    setAddOpen(true);
  };

  const handleCreateSku = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    setAddError(null);

    const qty = Number(newQty);
    const price = Number(newPrice);
    const minQty = Number(newMinQty);
    const yieldStd = Number(newYieldStd);

    if (!newName.trim()) {
      setAddError("請輸入品項名稱");
      return;
    }
    if (!Number.isFinite(qty) || qty < 0) {
      setAddError("現存數量不可為負數");
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setAddError("單價不可為負數");
      return;
    }
    if (!Number.isFinite(minQty) || minQty < 0) {
      setAddError("安全存量不可為負數");
      return;
    }
    if (!Number.isFinite(yieldStd) || yieldStd <= 0) {
      setAddError("標準出成率必須大於 0");
      return;
    }

    setIsCreating(true);
    try {
      const created = await createSku({
        itemCode: newItemCode.trim() || undefined,
        name: newName.trim(),
        category: newCategory,
        unit: newUnit,
        unitPrice: round2(price),
        initialQty: round2(qty),
        minQty: round2(minQty),
        yieldStd: round2(yieldStd),
      });
      setAddOpen(false);
      showToast(`已新增品項「${created.name}」`);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "新增品項失敗，請稍後再試");
    } finally {
      setIsCreating(false);
    }
  };

  const availableCategories = useMemo(() => {
    const coreSet = new Set<string>(CORE_STOCK_CATEGORIES);
    if (accountFilter !== "all") {
      return CATEGORIES.filter((cat) => CATEGORY_META[cat].accountId === accountFilter);
    }
    return CATEGORIES.filter(
      (cat) => coreSet.has(cat) || (categoryCounts.get(cat) ?? 0) > 0
    );
  }, [accountFilter, categoryCounts]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="庫存總表"
        subtitle={`農圃飯店實時貨品主檔 · ${availableCategories.length}類貨品 · ${ACCOUNT_IDS.length}個會計科目 · 共 ${skus.length} 個品項`}
        action={
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleExportCsv}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-stone-800 bg-white hover:bg-stone-100 border border-stone-300 rounded-sm transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>匯出 CSV</span>
            </button>
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] text-white rounded-sm transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>新增品項</span>
            </button>
          </div>
        }
      />

      {/* Summary Strip — 4 clean single-elevation stat blocks */}
      <section
        aria-label="庫存篩選統計"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4"
      >
        <div className="bg-white border border-stone-200 rounded-sm p-4">
          <div className="text-xs text-stone-500">顯示品項</div>
          <div className="mt-1.5 text-xl font-semibold text-stone-900 tabular-nums">
            {filteredSkus.length}
            <span className="text-xs font-normal text-stone-500 ml-1">
              / {skus.length} 項
            </span>
          </div>
        </div>
        <div className="bg-white border border-stone-200 rounded-sm p-4">
          <div className="text-xs text-stone-500">篩選庫存總值</div>
          <div className="mt-1.5 text-xl font-semibold text-[#253b33] tabular-nums">
            {formatHKD(filteredTotalValue)}
          </div>
        </div>
        <div className="bg-white border border-stone-200 rounded-sm p-4">
          <div className="text-xs text-stone-500">單價錄入進度</div>
          <div className="mt-1.5 text-xl font-semibold text-stone-900 tabular-nums">
            {pricedCount}
            <span className="text-xs font-normal text-stone-500 ml-1">
              已填 · {unpricedCount} 未填
            </span>
          </div>
        </div>
        <div className="bg-white border border-stone-200 rounded-sm p-4">
          <div className="text-xs text-stone-500">低於安全存量</div>
          <div
            className={`mt-1.5 text-xl font-semibold tabular-nums ${
              lowCount > 0 ? "text-red-800" : "text-stone-900"
            }`}
          >
            {lowCount} 項
          </div>
        </div>
      </section>

      {/* Search & Multi-Axis Filters */}
      <section
        aria-label="搜尋及篩選工具列"
        className="bg-white border border-stone-200 rounded-sm p-4 space-y-3"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          {/* Search */}
          <div className="md:col-span-5 relative">
            <label htmlFor="inventory-search" className="sr-only">
              搜尋貨品編號或品項名稱
            </label>
            <Search
              className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="inventory-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜尋貨品編號、品項名稱、英文或種類…"
              className="w-full pl-9 pr-8 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900 placeholder:text-stone-400"
            />
            {search && (
              <button
                type="button"
                aria-label="清除搜尋文字"
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* GL Account Filter */}
          <div className="md:col-span-3">
            <label htmlFor="inventory-account-filter" className="sr-only">
              會計科目篩選
            </label>
            <select
              id="inventory-account-filter"
              value={accountFilter}
              onChange={(e) =>
                handleAccountChange(e.target.value as "all" | AccountId)
              }
              className="w-full px-3 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900"
            >
              <option value="all">全部會計科目 ({ACCOUNT_IDS.length})</option>
              {ACCOUNT_IDS.map((acc) => (
                <option key={acc} value={acc}>
                  {acc} {ACCOUNT_LABELS[acc].description} ({accountCounts.get(acc) ?? 0})
                </option>
              ))}
            </select>
          </div>

          {/* 11-Type Category Filter */}
          <div className="md:col-span-2">
            <label htmlFor="inventory-category-filter" className="sr-only">
              貨品種類篩選
            </label>
            <select
              id="inventory-category-filter"
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as "all" | Category)
              }
              className="w-full px-3 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900"
            >
              <option value="all">
                全部種類 ({availableCategories.length})
              </option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat} ({categoryCounts.get(cat) ?? 0})
                </option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div className="md:col-span-2">
            <label htmlFor="inventory-status-filter" className="sr-only">
              庫存狀態篩選
            </label>
            <select
              id="inventory-status-filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as InventoryStatusFilter)
              }
              className="w-full px-3 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900"
            >
              <option value="all">全部狀態</option>
              <option value="unpriced">未填單價</option>
              <option value="in_stock">有現存庫存</option>
              <option value="low_stock">低於安全存量</option>
            </select>
          </div>
        </div>

        {/* Interactive 11-Type Quick Filter Bar */}
        <div
          role="group"
          aria-label="貨品種類快捷篩選"
          className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-stone-100"
        >
          <button
            type="button"
            onClick={() => setCategoryFilter("all")}
            className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
              categoryFilter === "all"
                ? "bg-[#253b33] text-white"
                : "bg-stone-100 text-stone-700 hover:bg-stone-200"
            }`}
          >
            全部
          </button>
          {availableCategories.map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap tabular-nums ${
                  active
                    ? "bg-[#253b33] text-white"
                    : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                }`}
              >
                {cat} {categoryCounts.get(cat) ?? 0}
              </button>
            );
          })}

          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setAccountFilter("all");
                setCategoryFilter("all");
                setStatusFilter("all");
              }}
              className="ml-auto px-2.5 py-1 text-xs text-[#ab8c5c] hover:text-[#8c6f43] font-medium whitespace-nowrap"
            >
              清除篩選
            </button>
          )}
        </div>
      </section>

      {editError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-sm px-4 py-3 text-sm text-red-800"
        >
          {editError}
        </div>
      )}

      {/* Desktop High-Density Table (>= 1024px) */}
      <section className="hidden lg:block bg-white border border-stone-200 rounded-sm overflow-x-auto">
        {filteredSkus.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <div className="text-sm text-stone-600">找不到符合篩選條件的品項。</div>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setAccountFilter("all");
                  setCategoryFilter("all");
                  setStatusFilter("all");
                }}
                className="text-xs font-medium text-[#253b33] underline"
              >
                重設全部篩選條件
              </button>
            )}
          </div>
        ) : (
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-stone-200 bg-[#f8f6f0] text-xs text-stone-600">
                <th className="text-left font-medium px-3.5 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort("itemCode")}
                    className="inline-flex items-center gap-1 hover:text-stone-900"
                  >
                    <span>貨品編號</span>
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="text-left font-medium px-3.5 py-3">
                  <button
                    type="button"
                    onClick={() => handleSort("name")}
                    className="inline-flex items-center gap-1 hover:text-stone-900"
                  >
                    <span>品項名稱</span>
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="text-left font-medium px-3.5 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort("category")}
                    className="inline-flex items-center gap-1 hover:text-stone-900"
                  >
                    <span>種類 · 科目</span>
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="text-center font-medium px-2.5 py-3 whitespace-nowrap">
                  單位
                </th>
                <th className="text-right font-medium px-3 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort("theoreticalQty")}
                    className="inline-flex items-center gap-1 hover:text-stone-900"
                  >
                    <span>現存數量</span>
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="text-right font-medium px-3 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort("unitPrice")}
                    className="inline-flex items-center gap-1 hover:text-stone-900"
                  >
                    <span>單價 (HKD)</span>
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="text-right font-medium px-3 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort("totalValue")}
                    className="inline-flex items-center gap-1 hover:text-stone-900"
                  >
                    <span>總值 (HKD)</span>
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="text-right font-medium px-3 py-3 whitespace-nowrap">
                  安全存量
                </th>
                <th className="text-right font-medium px-3.5 py-3 whitespace-nowrap">
                  操作
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {filteredSkus.map((sku) => {
                const isEditing = editingId === sku.id && draft !== null;
                const low = isLowStock(sku);
                const liveQty = isEditing ? Number(draft.theoreticalQty) || 0 : sku.theoreticalQty;
                const livePrice = isEditing ? Number(draft.unitPrice) || 0 : sku.unitPrice;
                const rowVal = stockValue({ theoreticalQty: liveQty, unitPrice: livePrice });

                return (
                  <tr
                    key={sku.id}
                    className={
                      isEditing
                        ? "bg-[#f8f6f0]"
                        : "hover:bg-stone-50/70 transition-colors"
                    }
                  >
                    <td className="px-3.5 py-2.5 font-mono text-xs text-stone-600 whitespace-nowrap">
                      {sku.itemCode}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium text-stone-900">{sku.name}</div>
                      {low && (
                        <div className="text-[11px] text-red-800 mt-0.5">
                          低於安全存量
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-xs text-stone-600 whitespace-nowrap tabular-nums">
                      <span>{sku.category}</span>
                      <span className="mx-1.5 text-stone-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-stone-500">{sku.accountId}</span>
                    </td>

                    {/* Unit */}
                    <td className="px-2.5 py-2 text-center whitespace-nowrap">
                      {isEditing ? (
                        <select
                          aria-label={`${sku.name} 單位`}
                          value={draft.unit}
                          onChange={(e) =>
                            setDraft({ ...draft, unit: e.target.value as Unit })
                          }
                          className="px-2 py-1 text-sm bg-white border border-stone-300 rounded-sm text-stone-900"
                        >
                          {UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-stone-700">{sku.unit}</span>
                      )}
                    </td>

                    {/* Qty */}
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {isEditing ? (
                        <input
                          aria-label={`${sku.name} 現存數量`}
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          value={draft.theoreticalQty}
                          onChange={(e) =>
                            setDraft({ ...draft, theoreticalQty: e.target.value })
                          }
                          onKeyDown={(e) => handleRowKeyDown(e, sku)}
                          className="w-24 px-2 py-1 text-right text-sm bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                        />
                      ) : (
                        <span className={low ? "text-red-800 font-medium" : "text-stone-900"}>
                          {formatWeight(sku.theoreticalQty)}
                        </span>
                      )}
                    </td>

                    {/* Unit Price */}
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {isEditing ? (
                        <input
                          aria-label={`${sku.name} 單價`}
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          value={draft.unitPrice}
                          onChange={(e) =>
                            setDraft({ ...draft, unitPrice: e.target.value })
                          }
                          onKeyDown={(e) => handleRowKeyDown(e, sku)}
                          className="w-28 px-2 py-1 text-right text-sm bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                        />
                      ) : sku.unitPrice === 0 ? (
                        <span className="text-amber-700 text-xs">未填單價</span>
                      ) : (
                        <span className="text-stone-900">{formatHKD(sku.unitPrice)}</span>
                      )}
                    </td>

                    {/* Total Value */}
                    <td className="px-3 py-2.5 text-right font-medium text-stone-900 tabular-nums whitespace-nowrap">
                      {formatHKD(rowVal)}
                    </td>

                    {/* Min Qty */}
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {isEditing ? (
                        <input
                          aria-label={`${sku.name} 安全存量`}
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          value={draft.minQty}
                          onChange={(e) =>
                            setDraft({ ...draft, minQty: e.target.value })
                          }
                          onKeyDown={(e) => handleRowKeyDown(e, sku)}
                          className="w-20 px-2 py-1 text-right text-sm bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                        />
                      ) : (
                        <span className="text-stone-500">
                          {sku.minQty > 0 ? formatWeight(sku.minQty) : "—"}
                        </span>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="px-3.5 py-2 text-right whitespace-nowrap">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isSavingRow}
                            aria-label={`儲存 ${sku.name}`}
                            onClick={() => void saveEditing(sku)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#253b33] hover:bg-[#1b2c26] disabled:opacity-50 text-white rounded-sm"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>儲存</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSavingRow}
                            aria-label={`取消編輯 ${sku.name}`}
                            onClick={cancelEditing}
                            className="px-2 py-1 text-xs text-stone-600 hover:text-stone-900 bg-white border border-stone-300 rounded-sm"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={`編輯 ${sku.name}`}
                          onClick={() => startEditing(sku)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-stone-700 hover:text-[#253b33] hover:bg-stone-100 border border-stone-200 rounded-sm transition-colors"
                        >
                          <Pencil className="w-3 h-3" aria-hidden="true" />
                          <span>編輯</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {/* Mobile & Tablet Card List (< 1024px) */}
      <section className="lg:hidden bg-white border border-stone-200 rounded-sm divide-y divide-stone-200">
        {filteredSkus.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-stone-500">
            找不到符合篩選條件的品項。
          </div>
        ) : (
          filteredSkus.map((sku) => {
            const isEditing = editingId === sku.id && draft !== null;
            const low = isLowStock(sku);

            return (
              <div
                key={sku.id}
                className={`p-4 space-y-3 ${isEditing ? "bg-[#f8f6f0]" : "bg-white"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-stone-500">
                      {sku.itemCode} · {sku.category} · {sku.accountId}
                    </div>
                    <div className="text-sm font-semibold text-stone-900 mt-0.5">
                      {sku.name}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-semibold text-stone-900 tabular-nums">
                      {formatHKD(stockValue(sku))}
                    </div>
                    {low && (
                      <div className="text-[11px] text-red-800">低於安全存量</div>
                    )}
                  </div>
                </div>

                {!isEditing ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-xs text-stone-600 tabular-nums">
                      現存 {formatWeight(sku.theoreticalQty)} {sku.unit} · 單價{" "}
                      {sku.unitPrice > 0 ? (
                        formatHKD(sku.unitPrice)
                      ) : (
                        <span className="text-amber-700">未填</span>
                      )}
                      {sku.minQty > 0 ? ` · 安全 ${formatWeight(sku.minQty)}` : ""}
                    </div>
                    <button
                      type="button"
                      aria-label={`編輯 ${sku.name}`}
                      onClick={() => startEditing(sku)}
                      className="min-h-[40px] px-3 text-xs font-medium text-stone-700 bg-stone-50 hover:bg-stone-100 border border-stone-300 rounded-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>編輯</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3 pt-2 border-t border-stone-200">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor={`mob-qty-${sku.id}`}
                          className="block text-xs text-stone-600 mb-1"
                        >
                          現存數量
                        </label>
                        <input
                          id={`mob-qty-${sku.id}`}
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          value={draft.theoreticalQty}
                          onChange={(e) =>
                            setDraft({ ...draft, theoreticalQty: e.target.value })
                          }
                          className="w-full min-h-[44px] px-3 py-2 text-base bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`mob-price-${sku.id}`}
                          className="block text-xs text-stone-600 mb-1"
                        >
                          單價 (HKD)
                        </label>
                        <input
                          id={`mob-price-${sku.id}`}
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          value={draft.unitPrice}
                          onChange={(e) =>
                            setDraft({ ...draft, unitPrice: e.target.value })
                          }
                          className="w-full min-h-[44px] px-3 py-2 text-base bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`mob-unit-${sku.id}`}
                          className="block text-xs text-stone-600 mb-1"
                        >
                          單位
                        </label>
                        <select
                          id={`mob-unit-${sku.id}`}
                          value={draft.unit}
                          onChange={(e) =>
                            setDraft({ ...draft, unit: e.target.value as Unit })
                          }
                          className="w-full min-h-[44px] px-3 py-2 text-base bg-white border border-stone-300 rounded-sm text-stone-900"
                        >
                          {UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor={`mob-min-${sku.id}`}
                          className="block text-xs text-stone-600 mb-1"
                        >
                          安全存量
                        </label>
                        <input
                          id={`mob-min-${sku.id}`}
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          value={draft.minQty}
                          onChange={(e) =>
                            setDraft({ ...draft, minQty: e.target.value })
                          }
                          className="w-full min-h-[44px] px-3 py-2 text-base bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isSavingRow}
                        onClick={cancelEditing}
                        className="min-h-[44px] px-3 text-sm text-stone-700 bg-white border border-stone-300 rounded-sm"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={isSavingRow}
                        onClick={() => void saveEditing(sku)}
                        className="min-h-[44px] px-3 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] disabled:opacity-50 text-white rounded-sm"
                      >
                        {isSavingRow ? "儲存中…" : "儲存修改"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>

      {/* Add New Item Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="關閉新增品項視窗"
            onClick={() => setAddOpen(false)}
            className="fixed inset-0 bg-stone-900/45"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-sku-modal-title"
            className="relative z-10 w-full max-w-lg bg-white border border-stone-200 rounded-sm p-5 md:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-stone-200">
              <h2
                id="add-sku-modal-title"
                className="text-base font-semibold text-stone-900"
              >
                新增庫存品項
              </h2>
              <button
                type="button"
                aria-label="關閉視窗"
                onClick={() => setAddOpen(false)}
                className="p-1.5 text-stone-500 hover:text-stone-900"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {addError && (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 rounded-sm px-3 py-2 text-xs text-red-800"
              >
                {addError}
              </div>
            )}

            <form onSubmit={handleCreateSku} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="modal-new-category"
                    className="block text-xs text-stone-600 mb-1"
                  >
                    貨品種類
                  </label>
                  <select
                    id="modal-new-category"
                    value={newCategory}
                    onChange={(e) => {
                      const cat = e.target.value as Category;
                      setNewCategory(cat);
                      setNewUnit(CATEGORY_META[cat].defaultUnit);
                      setNewYieldStd(String(CATEGORY_META[cat].defaultYieldStd));
                    }}
                    className="w-full px-3 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}（{CATEGORY_META[cat].accountId}）
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="modal-new-code"
                    className="block text-xs text-stone-600 mb-1"
                  >
                    貨品編號（選填）
                  </label>
                  <input
                    id="modal-new-code"
                    type="text"
                    value={newItemCode}
                    onChange={(e) => setNewItemCode(e.target.value)}
                    placeholder="例：027-KIT-ABALONE"
                    className="w-full px-3 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900 font-mono"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="modal-new-name"
                  className="block text-xs text-stone-600 mb-1"
                >
                  品項名稱
                </label>
                <input
                  id="modal-new-name"
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="例：20頭日本網鮑(斤)"
                  className="w-full px-3 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900"
                />
                <div className="text-[11px] text-stone-500 mt-1">
                  對應會計科目：{CATEGORY_META[newCategory].accountId} ·{" "}
                  {CATEGORY_META[newCategory].accountDescription}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label
                    htmlFor="modal-new-unit"
                    className="block text-xs text-stone-600 mb-1"
                  >
                    單位
                  </label>
                  <select
                    id="modal-new-unit"
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value as Unit)}
                    className="w-full px-2.5 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="modal-new-qty"
                    className="block text-xs text-stone-600 mb-1"
                  >
                    現存數量
                  </label>
                  <input
                    id="modal-new-qty"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={newQty}
                    onChange={(e) => setNewQty(e.target.value)}
                    className="w-full px-2.5 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="modal-new-price"
                    className="block text-xs text-stone-600 mb-1"
                  >
                    單價 (HKD)
                  </label>
                  <input
                    id="modal-new-price"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    className="w-full px-2.5 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="modal-new-min"
                    className="block text-xs text-stone-600 mb-1"
                  >
                    安全存量
                  </label>
                  <input
                    id="modal-new-min"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={newMinQty}
                    onChange={(e) => setNewMinQty(e.target.value)}
                    className="w-full px-2.5 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                  />
                </div>
              </div>

              {CATEGORY_META[newCategory].soakable && (
                <div>
                  <label
                    htmlFor="modal-new-yield"
                    className="block text-xs text-stone-600 mb-1"
                  >
                    標準浸發出成率（倍）
                  </label>
                  <input
                    id="modal-new-yield"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0.1"
                    value={newYieldStd}
                    onChange={(e) => setNewYieldStd(e.target.value)}
                    className="w-32 px-2.5 py-2 text-base md:text-sm bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-200">
                <button
                  type="button"
                  disabled={isCreating}
                  onClick={() => setAddOpen(false)}
                  className="px-4 py-2 text-sm text-stone-700 bg-white hover:bg-stone-100 border border-stone-300 rounded-sm"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="px-5 py-2 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] disabled:opacity-50 text-white rounded-sm"
                >
                  {isCreating ? "新增中…" : "確認新增"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
