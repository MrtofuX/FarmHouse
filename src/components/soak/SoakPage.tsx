import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Droplets } from "lucide-react";
import { formatWeight, isYieldAbnormal, yieldRate } from "../../lib/calc";
import type { AppRoute } from "../../lib/router";
import { CATEGORY_META } from "../../lib/schemas";
import { useInventoryStore } from "../../lib/store";
import { PageHeader } from "../ui/PageHeader";
import { SectionLabel } from "../ui/SectionLabel";

interface SoakPageProps {
  onNavigate: (route: AppRoute) => void;
}

export function SoakPage({ onNavigate }: SoakPageProps) {
  const skus = useInventoryStore((s) => s.skus);
  const soaks = useInventoryStore((s) => s.soaks);
  const startSoak = useInventoryStore((s) => s.startSoak);
  const finishSoak = useInventoryStore((s) => s.finishSoak);
  const syncFromServer = useInventoryStore((s) => s.syncFromServer);
  const showToast = useInventoryStore((s) => s.showToast);

  const [showAllCategories, setShowAllCategories] = useState(false);

  const soakableSkus = useMemo(
    () => skus.filter((s) => CATEGORY_META[s.category].soakable),
    [skus]
  );
  const selectableSkus = showAllCategories ? skus : soakableSkus;

  const [selectedSkuId, setSelectedSkuId] = useState<string>(
    () => soakableSkus[0]?.id ?? skus[0]?.id ?? ""
  );
  const [dryWeightStr, setDryWeightStr] = useState("1.0");
  const [formError, setFormError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  // Inline finish drawer state
  const [editingBatchId, setEditingBatchId] = useState<string | null>(null);
  const [wetWeightStr, setWetWeightStr] = useState("");
  const [finishError, setFinishError] = useState<string | null>(null);
  const [isFinishing, setIsFinishing] = useState(false);

  useEffect(() => {
    if (
      selectableSkus.length > 0 &&
      !selectableSkus.some((s) => s.id === selectedSkuId)
    ) {
      setSelectedSkuId(selectableSkus[0].id);
    }
  }, [selectableSkus, selectedSkuId]);

  useEffect(() => {
    if (!editingBatchId) return;
    const target = soaks.find((b) => b.id === editingBatchId);
    if (!target || target.wetWeight !== null) {
      setEditingBatchId(null);
      setWetWeightStr("");
      setFinishError(null);
    }
  }, [soaks, editingBatchId]);

  const skuMap = new Map(skus.map((s) => [s.id, s]));
  const activeSku = skuMap.get(selectedSkuId) ?? selectableSkus[0] ?? skus[0];

  const handleStartSoak = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isStarting) return;
    setFormError(null);
    const weight = Number(dryWeightStr);
    if (!activeSku) {
      setFormError("請選擇浸發品項");
      return;
    }
    if (!Number.isFinite(weight) || weight <= 0) {
      setFormError("乾重必須大於 0");
      return;
    }

    setIsStarting(true);
    try {
      const created = await startSoak(activeSku.id, weight);
      if (created) {
        setDryWeightStr("1.0");
        showToast(`已開始浸發批次 ${created.batchNo}（${activeSku.name}）`);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "建立浸發批次失敗，請稍後再試");
    } finally {
      setIsStarting(false);
    }
  };

  const handleOpenFinish = (batchId: string, suggestedWet: number) => {
    setEditingBatchId(batchId);
    setWetWeightStr(suggestedWet > 0 ? suggestedWet.toFixed(1) : "");
    setFinishError(null);
  };

  const handleSaveFinish = async (batchId: string) => {
    if (isFinishing) return;
    setFinishError(null);
    const wet = Number(wetWeightStr);
    if (!Number.isFinite(wet) || wet <= 0) {
      setFinishError("發後重量必須大於 0");
      return;
    }

    setIsFinishing(true);
    try {
      await finishSoak(batchId, wet);
      setEditingBatchId(null);
      setWetWeightStr("");
      showToast("已記錄發後重量並更新出成率");
    } catch (err) {
      setFinishError(err instanceof Error ? err.message : "更新發後重量失敗，請稍後再試");
      void syncFromServer({ force: true });
    } finally {
      setIsFinishing(false);
    }
  };

  const inProgressCount = soaks.filter((b) => b.wetWeight === null).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="浸發管理"
        subtitle="登記乾貨乾重及發後重量，自動計算出成率；低於標準 90% 即標紅警示"
        action={
          <button
            type="button"
            onClick={() => onNavigate("/count")}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-sm font-medium text-stone-700 bg-white hover:bg-stone-100 border border-stone-300 rounded-sm transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>返回實物盤點</span>
          </button>
        }
      />

      {/* Start New Batch Form — 1 col mobile, 3 cols PC */}
      <form
        onSubmit={handleStartSoak}
        className="bg-white border border-stone-200 rounded-sm p-4 md:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionLabel>新增浸發批次</SectionLabel>
          <button
            type="button"
            onClick={() => setShowAllCategories((prev) => !prev)}
            className="text-xs text-stone-600 hover:text-stone-900 underline underline-offset-4 whitespace-nowrap"
          >
            {showAllCategories
              ? `僅顯示需浸發乾貨（${soakableSkus.length} 項）`
              : `顯示全部 11 類品項（${skus.length} 項）`}
          </button>
        </div>

        {formError && (
          <div role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 px-3 py-2 rounded-sm">
            {formError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <label htmlFor="soak-sku" className="block text-xs text-stone-600 mb-1">
              選擇品項
            </label>
            <select
              id="soak-sku"
              value={selectedSkuId}
              onChange={(e) => setSelectedSkuId(e.target.value)}
              className="w-full px-3 py-2.5 bg-white border border-stone-300 rounded-sm text-stone-900"
            >
              {selectableSkus.map((sku) => (
                <option key={sku.id} value={sku.id}>
                  [{sku.category}] {sku.name}（標準 {sku.yieldStd.toFixed(1)}x）
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="soak-dry-weight" className="block text-xs text-stone-600 mb-1">
              乾重（{activeSku?.unit ?? "斤"}）
            </label>
            <input
              id="soak-dry-weight"
              type="number"
              inputMode="decimal"
              step="any"
              min="0.01"
              value={dryWeightStr}
              onChange={(e) => setDryWeightStr(e.target.value)}
              className="w-full px-3 py-2.5 bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
            />
          </div>

          <button
            type="submit"
            disabled={isStarting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] disabled:bg-stone-300 disabled:text-stone-500 text-white rounded-sm transition-colors h-[46px]"
          >
            <Droplets className="w-4 h-4" aria-hidden="true" />
            <span>{isStarting ? "登記中…" : "開始浸發"}</span>
          </button>
        </div>
      </form>

      {/* Soak Batches List */}
      <section className="bg-white border border-stone-200 rounded-sm">
        <div className="px-4 md:px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
          <SectionLabel>浸發批次紀錄</SectionLabel>
          <span className="text-xs text-stone-500 tabular-nums">
            浸發中 {inProgressCount} 批 · 共 {soaks.length} 批
          </span>
        </div>

        {soaks.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-stone-500">
            未有浸發批次，喺上面開始第一批。
          </div>
        ) : (
          <ul className="divide-y divide-stone-200">
            {soaks.map((batch) => {
              const sku = skuMap.get(batch.skuId);
              const rate = yieldRate(batch);
              const abnormal = isYieldAbnormal(batch, sku);
              const isEditing = editingBatchId === batch.id;
              const unit = sku?.unit ?? "斤";

              return (
                <li key={batch.id} className="px-4 md:px-5 py-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-stone-900">
                        {sku?.name ?? "未知品項"}
                      </div>
                      <div className="text-xs text-stone-500 mt-0.5 tabular-nums">
                        批次 {batch.batchNo} · {batch.startedAt} · 乾重{" "}
                        {formatWeight(batch.dryWeight)} {unit}
                        {batch.wetWeight !== null
                          ? ` · 發後重 ${formatWeight(batch.wetWeight)} ${unit}`
                          : " · 浸發中"}
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                      {rate === null ? (
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenFinish(
                              batch.id,
                              batch.dryWeight * (sku?.yieldStd ?? 3)
                            )
                          }
                          className="px-4 py-2 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] text-white rounded-sm transition-colors whitespace-nowrap"
                        >
                          記發後重
                        </button>
                      ) : (
                        <div className="text-right">
                          <div
                            className={`text-lg font-semibold tabular-nums ${
                              abnormal ? "text-red-800" : "text-[#253b33]"
                            }`}
                          >
                            {rate.toFixed(2)}x
                          </div>
                          <div
                            className={`text-xs tabular-nums ${
                              abnormal ? "text-red-800 font-medium" : "text-stone-500"
                            }`}
                          >
                            {abnormal ? "偏低異常 · " : "正常 · "}
                            標準 {sku ? `${sku.yieldStd.toFixed(1)}x` : "—"}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Inline Wet Weight Entry */}
                  {isEditing && (
                    <div className="bg-[#f8f6f0] border border-stone-200 rounded-sm p-3.5 space-y-2.5">
                      {finishError && (
                        <div className="text-xs text-red-800">{finishError}</div>
                      )}
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
                        <div className="flex-1">
                          <label
                            htmlFor={`wet-${batch.id}`}
                            className="block text-xs text-stone-600 mb-1"
                          >
                            輸入發後重量（{unit}）
                          </label>
                          <input
                            id={`wet-${batch.id}`}
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min="0.01"
                            value={wetWeightStr}
                            onChange={(e) => setWetWeightStr(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-stone-300 rounded-sm text-stone-900 tabular-nums"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isFinishing}
                            onClick={() => void handleSaveFinish(batch.id)}
                            className="flex-1 sm:flex-none px-4 py-2.5 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] disabled:bg-stone-300 disabled:text-stone-500 text-white rounded-sm transition-colors"
                          >
                            {isFinishing ? "儲存中…" : "儲存"}
                          </button>
                          <button
                            type="button"
                            disabled={isFinishing}
                            onClick={() => setEditingBatchId(null)}
                            className="flex-1 sm:flex-none px-4 py-2.5 text-sm text-stone-700 bg-white border border-stone-300 hover:bg-stone-100 rounded-sm transition-colors disabled:opacity-50"
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
