import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Plus, Trash2 } from "lucide-react";
import {
  formatHKD,
  formatPercent,
  formatWeight,
  isPriceSpike,
  priceChange,
  round2,
} from "../../lib/calc";
import { offsetDateIsoHK } from "../../lib/date";
import type { AppRoute } from "../../lib/router";
import { CATEGORIES, CATEGORY_META, newSkuInputSchema, UNITS } from "../../lib/schemas";
import type { Category, IntakeLine, Unit } from "../../lib/schemas";
import { useInventoryStore } from "../../lib/store";
import { PageHeader } from "../ui/PageHeader";
import { SectionLabel } from "../ui/SectionLabel";

const NEW_SKU_VALUE = "__NEW_SKU__";
const QUICK_QTYS = [0.5, 1.0, 2.0, 3.0, 5.0] as const;

type DatePreset = "today" | "yesterday" | "dayBefore" | "custom";

interface StagedLine extends IntakeLine {
  localId: string;
  category: Category;
}

interface ManualIntakePageProps {
  onNavigate: (route: AppRoute) => void;
}

export function ManualIntakePage({ onNavigate }: ManualIntakePageProps) {
  const skus = useInventoryStore((s) => s.skus);
  const suppliers = useInventoryStore((s) => s.suppliers);
  const addIntake = useInventoryStore((s) => s.addIntake);
  const createSku = useInventoryStore((s) => s.createSku);
  const showToast = useInventoryStore((s) => s.showToast);

  // Section 1: Date & Supplier
  const [datePreset, setDatePreset] = useState<DatePreset>("today");
  const [customDate, setCustomDate] = useState(() => offsetDateIsoHK(0));
  const [supplier, setSupplier] = useState(suppliers[0] ?? "店內廚房內部調撥");
  const [customSupplier, setCustomSupplier] = useState("");

  // Section 2: Category & Item (existing or new)
  const [category, setCategory] = useState<Category>("鮑魚");
  const categorySkus = useMemo(
    () => skus.filter((s) => s.category === category),
    [skus, category]
  );
  const [selectedSkuId, setSelectedSkuId] = useState<string>(
    () => skus.find((s) => s.category === "鮑魚")?.id ?? NEW_SKU_VALUE
  );

  // New SKU inline form fields
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState<Unit>(CATEGORY_META["鮑魚"].defaultUnit);
  const [newMinQty, setNewMinQty] = useState("0");
  const [newYieldStd, setNewYieldStd] = useState(
    String(CATEGORY_META["鮑魚"].defaultYieldStd)
  );

  // Section 3: Qty & Unit Price
  const [qtyStr, setQtyStr] = useState("1.0");
  const [priceStr, setPriceStr] = useState(() => {
    const first = skus.find((s) => s.category === "鮑魚");
    return first && first.unitPrice > 0 ? String(first.unitPrice) : "";
  });

  // Batch staging queue
  const [stagedLines, setStagedLines] = useState<StagedLine[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reconcile selectedSkuId if server sync or reset removes a previously created SKU
  useEffect(() => {
    if (selectedSkuId === NEW_SKU_VALUE) return;
    const stillExists = categorySkus.some((s) => s.id === selectedSkuId);
    if (!stillExists) {
      if (categorySkus.length > 0) {
        setSelectedSkuId(categorySkus[0].id);
        setPriceStr(
          categorySkus[0].unitPrice > 0 ? String(categorySkus[0].unitPrice) : ""
        );
      } else {
        setSelectedSkuId(NEW_SKU_VALUE);
        setPriceStr("");
      }
    }
  }, [categorySkus, selectedSkuId]);

  // Reconcile supplier dropdown if suppliers list updates from server
  useEffect(() => {
    if (supplier !== "__CUSTOM__" && suppliers.length > 0 && !suppliers.includes(supplier)) {
      setSupplier(suppliers[0]);
    }
  }, [suppliers, supplier]);

  const isCreatingNew = selectedSkuId === NEW_SKU_VALUE;
  const activeSku = isCreatingNew
    ? undefined
    : skus.find((s) => s.id === selectedSkuId);

  const resolvedDate =
    datePreset === "today"
      ? offsetDateIsoHK(0)
      : datePreset === "yesterday"
      ? offsetDateIsoHK(1)
      : datePreset === "dayBefore"
      ? offsetDateIsoHK(2)
      : customDate;

  const resolvedSupplier =
    supplier === "__CUSTOM__" ? customSupplier.trim() || "其他來源" : supplier;

  const handleCategoryChange = (nextCategory: Category) => {
    setCategory(nextCategory);
    setFormError(null);
    const meta = CATEGORY_META[nextCategory];
    setNewUnit(meta.defaultUnit);
    setNewYieldStd(String(meta.defaultYieldStd));
    const matching = skus.filter((s) => s.category === nextCategory);
    if (matching.length > 0) {
      setSelectedSkuId(matching[0].id);
      setPriceStr(matching[0].unitPrice > 0 ? String(matching[0].unitPrice) : "");
    } else {
      setSelectedSkuId(NEW_SKU_VALUE);
      setPriceStr("");
    }
  };

  const handleSkuChange = (nextId: string) => {
    setSelectedSkuId(nextId);
    setFormError(null);
    if (nextId === NEW_SKU_VALUE) {
      setPriceStr("");
      return;
    }
    const found = skus.find((s) => s.id === nextId);
    if (found) {
      setPriceStr(found.unitPrice > 0 ? String(found.unitPrice) : "");
    }
  };

  const qtyNum = Number(qtyStr);
  const priceNum = Number(priceStr);
  const validCurrentNumbers =
    Number.isFinite(qtyNum) && qtyNum > 0 && Number.isFinite(priceNum) && priceNum > 0;

  const currentSubtotal = validCurrentNumbers ? round2(qtyNum * priceNum) : 0;
  const currentUnit: Unit = isCreatingNew ? newUnit : activeSku?.unit ?? "斤";
  const priceSpike =
    !isCreatingNew && activeSku && validCurrentNumbers
      ? isPriceSpike(priceNum, activeSku.unitPrice)
      : false;
  const priceDiffRatio =
    !isCreatingNew && activeSku && validCurrentNumbers
      ? priceChange(priceNum, activeSku.unitPrice)
      : 0;

  const buildCurrentEntry = async (): Promise<StagedLine | null> => {
    setFormError(null);

    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setFormError("請輸入大於 0 的入貨數量");
      return null;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      setFormError("請輸入大於 0 的港幣單價");
      return null;
    }

    if (isCreatingNew) {
      const parsed = newSkuInputSchema.safeParse({
        name: newName,
        category,
        unit: newUnit,
        minQty: Number(newMinQty),
        yieldStd: Number(newYieldStd),
      });
      if (!parsed.success) {
        setFormError(parsed.error.issues[0]?.message ?? "新品項資料不完整");
        return null;
      }

      const created = await createSku({
        ...parsed.data,
        unitPrice: round2(priceNum),
        initialQty: 0,
      });

      setNewName("");
      setSelectedSkuId(created.id);

      return {
        localId: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        skuId: created.id,
        rawName: created.name,
        category: created.category,
        unit: created.unit,
        qty: round2(qtyNum),
        unitPrice: round2(priceNum),
        confidence: 1,
      };
    }

    if (!activeSku) {
      setFormError("請選擇入貨品項");
      return null;
    }

    return {
      localId: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      skuId: activeSku.id,
      rawName: activeSku.name,
      category: activeSku.category,
      unit: activeSku.unit,
      qty: round2(qtyNum),
      unitPrice: round2(priceNum),
      confidence: 1,
    };
  };

  const handleAddToQueue = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const entry = await buildCurrentEntry();
      if (!entry) return;
      setStagedLines((prev) => [...prev, entry]);
      showToast(`已加入待入貨清單：${entry.rawName}（${entry.qty} ${entry.unit}）`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "建立品項失敗，請稍後再試");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDirectOrBatch = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setFormError(null);
    try {
      let linesToCommit = [...stagedLines];

      if (linesToCommit.length === 0) {
        const single = await buildCurrentEntry();
        if (!single) return;
        linesToCommit = [single];
      }

      const saved = await addIntake({
        supplier: resolvedSupplier,
        date: resolvedDate,
        source: "manual",
        lines: linesToCommit.map(({ localId: _id, category: _cat, ...rest }) => rest),
      });

      setStagedLines([]);
      setQtyStr("1.0");
      showToast(
        `手動入貨成功：${saved.lines.length} 個品項，共 ${formatHKD(saved.total)}`
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "入貨寫入失敗，請稍後再試");
    } finally {
      setIsSubmitting(false);
    }
  };

  const stagedTotal = round2(
    stagedLines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0)
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="手動入貨"
        subtitle="透過下拉選單快速登記日常補貨或廚房調撥，支援即場建立全新品項與批量入庫"
        action={
          <button
            type="button"
            onClick={() => onNavigate("/intake")}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-sm font-medium text-stone-700 bg-white hover:bg-stone-100 border border-stone-300 rounded-sm transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>返回影相入貨</span>
          </button>
        }
      />

      {formError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-sm px-4 py-3 text-sm text-red-800"
        >
          {formError}
        </div>
      )}

      <div className="bg-white border border-stone-200 rounded-sm p-4 md:p-6 space-y-6">
        {/* Section 1: Date & Supplier */}
        <section className="space-y-3">
          <SectionLabel>一、入貨日期與來源</SectionLabel>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label htmlFor="manual-date-preset" className="block text-xs text-stone-600">
                入貨日期
              </label>
              <select
                id="manual-date-preset"
                value={datePreset}
                onChange={(e) => setDatePreset(e.target.value as DatePreset)}
                className="w-full px-3 py-2.5 bg-white border border-stone-300 rounded-sm text-stone-900"
              >
                <option value="today">今日（{offsetDateIsoHK(0)}）</option>
                <option value="yesterday">昨日（{offsetDateIsoHK(1)}）</option>
                <option value="dayBefore">前日（{offsetDateIsoHK(2)}）</option>
                <option value="custom">自訂日期…</option>
              </select>
              {datePreset === "custom" && (
                <input
                  aria-label="自訂入貨日期"
                  type="date"
                  value={customDate}
                  onChange={(e) => setCustomDate(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                />
              )}
            </div>

            <div className="space-y-2">
              <label htmlFor="manual-supplier" className="block text-xs text-stone-600">
                供應商／來源
              </label>
              <select
                id="manual-supplier"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                className="w-full px-3 py-2.5 bg-white border border-stone-300 rounded-sm text-stone-900"
              >
                {suppliers.map((sup) => (
                  <option key={sup} value={sup}>
                    {sup}
                  </option>
                ))}
                <option value="__CUSTOM__">其他供應商（手動輸入）</option>
              </select>
              {supplier === "__CUSTOM__" && (
                <input
                  aria-label="輸入其他供應商名稱"
                  type="text"
                  value={customSupplier}
                  onChange={(e) => setCustomSupplier(e.target.value)}
                  placeholder="輸入供應商名稱"
                  className="w-full px-3 py-2 bg-white border border-stone-300 rounded-sm text-stone-900"
                />
              )}
            </div>
          </div>
        </section>

        {/* Section 2: Category & Item */}
        <section className="space-y-3 pt-5 border-t border-stone-200">
          <SectionLabel>二、類別與品項</SectionLabel>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="manual-category" className="block text-xs text-stone-600 mb-1.5">
                貨品種類
              </label>
              <select
                id="manual-category"
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value as Category)}
                className="w-full px-3 py-2.5 bg-white border border-stone-300 rounded-sm text-stone-900"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="manual-sku" className="block text-xs text-stone-600 mb-1.5">
                選擇品項
              </label>
              <select
                id="manual-sku"
                value={selectedSkuId}
                onChange={(e) => handleSkuChange(e.target.value)}
                className="w-full px-3 py-2.5 bg-white border border-stone-300 rounded-sm text-stone-900"
              >
                {categorySkus.map((sku) => (
                  <option key={sku.id} value={sku.id}>
                    {sku.itemCode} · {sku.name}（現存 {formatWeight(sku.theoreticalQty)} {sku.unit}）
                  </option>
                ))}
                <option value={NEW_SKU_VALUE}>＋ 新增品項…</option>
              </select>
            </div>
          </div>

          {isCreatingNew && (
            <div className="bg-[#f8f6f0] border border-stone-200 rounded-sm p-4 space-y-3">
              <div className="text-xs font-medium text-[#ab8c5c]">
                建立全新{category}品項（確認入貨時同步寫入品項清單）
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="sm:col-span-2 lg:col-span-1">
                  <label htmlFor="new-sku-name" className="block text-xs text-stone-600 mb-1">
                    新品項名稱
                  </label>
                  <input
                    id="new-sku-name"
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="例：日本吉品鮑 25頭"
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-sm text-stone-900"
                  />
                </div>
                <div>
                  <label htmlFor="new-sku-unit" className="block text-xs text-stone-600 mb-1">
                    單位
                  </label>
                  <select
                    id="new-sku-unit"
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value as Unit)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-sm text-stone-900"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="new-sku-min" className="block text-xs text-stone-600 mb-1">
                    安全存量
                  </label>
                  <input
                    id="new-sku-min"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={newMinQty}
                    onChange={(e) => setNewMinQty(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="new-sku-yield" className="block text-xs text-stone-600 mb-1">
                    標準出成率（倍）
                  </label>
                  <input
                    id="new-sku-yield"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0.1"
                    value={newYieldStd}
                    onChange={(e) => setNewYieldStd(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                  />
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Section 3: Quantity & Unit Price */}
        <section className="space-y-4 pt-5 border-t border-stone-200">
          <SectionLabel>三、入貨庫存數量與單價</SectionLabel>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label htmlFor="manual-qty" className="block text-xs text-stone-600">
                入貨庫存數量（{currentUnit}）
              </label>
              <input
                id="manual-qty"
                type="number"
                inputMode="decimal"
                step="any"
                min="0.01"
                value={qtyStr}
                onChange={(e) => setQtyStr(e.target.value)}
                className="w-full px-3 py-2.5 bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
              />
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="快捷數量">
                {QUICK_QTYS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setQtyStr(preset.toFixed(1))}
                    className={`px-3 py-1.5 text-xs font-medium rounded-sm border transition-colors tabular-nums ${
                      Number(qtyStr) === preset
                        ? "bg-[#253b33] text-white border-[#253b33]"
                        : "bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200"
                    }`}
                  >
                    {preset.toFixed(1)} {currentUnit}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="manual-price" className="block text-xs text-stone-600">
                單價（HKD／{currentUnit}）
              </label>
              <input
                id="manual-price"
                type="number"
                inputMode="decimal"
                step="any"
                min="0.01"
                value={priceStr}
                onChange={(e) => setPriceStr(e.target.value)}
                placeholder="輸入港幣單價"
                className="w-full px-3 py-2.5 bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
              />
              {activeSku && (
                <div className="text-xs text-stone-500 tabular-nums">
                  {activeSku.unitPrice > 0
                    ? `上次入貨單價：${formatHKD(activeSku.unitPrice)}／${activeSku.unit}`
                    : "尚未錄入參考單價（入貨後將自動更新）"}
                </div>
              )}
              {priceSpike && activeSku && (
                <div className="text-xs font-medium text-red-800 tabular-nums">
                  注意：單價比上次高 {formatPercent(priceDiffRatio)}（超出 1% 提醒線）
                </div>
              )}
            </div>
          </div>

          {/* Live Preview Row */}
          <div className="bg-[#f8f6f0] border border-stone-200 rounded-sm px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-sm">
            <div className="text-stone-600">
              本項小計：
              <span className="font-semibold text-stone-900 tabular-nums ml-1">
                {formatHKD(currentSubtotal)}
              </span>
            </div>
            <div className="text-stone-600 tabular-nums">
              入貨後預計庫存：
              <span className="font-semibold text-[#253b33] ml-1">
                {formatWeight((activeSku?.theoreticalQty ?? 0) + (validCurrentNumbers ? qtyNum : 0))}{" "}
                {currentUnit}
              </span>
            </div>
          </div>

          {/* Primary & Queue Actions */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleAddToQueue()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-800 border border-stone-300 rounded-sm transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>加入清單（連續登記多項）</span>
            </button>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleConfirmDirectOrBatch()}
              className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] disabled:bg-stone-300 disabled:text-stone-500 text-white rounded-sm transition-colors"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              <span>
                {isSubmitting
                  ? "入貨寫入中…"
                  : stagedLines.length > 0
                  ? `確認批量入貨（${stagedLines.length} 項）`
                  : "確認入貨"}
              </span>
            </button>
          </div>
        </section>
      </div>

      {/* Staged Batch Queue */}
      {stagedLines.length > 0 && (
        <section className="bg-white border border-stone-200 rounded-sm">
          <div className="px-4 md:px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
            <SectionLabel>待入貨清單</SectionLabel>
            <span className="text-xs text-stone-600 tabular-nums">
              共 {stagedLines.length} 項 · 合計 {formatHKD(stagedTotal)}
            </span>
          </div>
          <ul className="divide-y divide-stone-200">
            {stagedLines.map((line) => (
              <li
                key={line.localId}
                className="px-4 md:px-5 py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-stone-900 truncate">
                    {line.rawName}
                  </div>
                  <div className="text-xs text-stone-500 tabular-nums">
                    {line.category} · {formatWeight(line.qty)} {line.unit} ×{" "}
                    {formatHKD(line.unitPrice)}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-sm font-semibold text-stone-900 tabular-nums">
                    {formatHKD(line.qty * line.unitPrice)}
                  </span>
                  <button
                    type="button"
                    aria-label={`移除待入貨品項 ${line.rawName}`}
                    onClick={() =>
                      setStagedLines((prev) => prev.filter((item) => item.localId !== line.localId))
                    }
                    className="p-2 text-stone-400 hover:text-red-800 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
