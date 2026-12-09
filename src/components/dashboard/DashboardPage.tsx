import { ArrowDownRight, ArrowRight, Camera, Droplets, Scale, TableProperties } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  abnormalSoakBatches,
  categoryTotals,
  formatHKD,
  formatSignedHKD,
  formatWeight,
  lowStockSkus,
  totalStockValue,
  totalVarianceValue,
  yieldRate,
} from "../../lib/calc";
import { formatTodayDateHK } from "../../lib/date";
import type { AppRoute } from "../../lib/router";
import { useInventoryStore } from "../../lib/store";
import { PageHeader } from "../ui/PageHeader";
import { SectionLabel } from "../ui/SectionLabel";

interface DashboardPageProps {
  onNavigate: (route: AppRoute) => void;
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const skus = useInventoryStore((s) => s.skus);
  const soaks = useInventoryStore((s) => s.soaks);
  const counts = useInventoryStore((s) => s.counts);
  const monthlyUsage = useInventoryStore((s) => s.monthlyUsage);

  const latestCount = counts[0];
  const stockVal = totalStockValue(skus);
  const varianceVal = totalVarianceValue(skus, latestCount);
  const lowItems = lowStockSkus(skus);
  const abnormalBatches = abnormalSoakBatches(soaks, skus);
  const catData = categoryTotals(skus);
  const skuMap = new Map(skus.map((s) => [s.id, s]));
  const pricedCount = skus.filter((s) => s.unitPrice > 0).length;

  const varianceColorClass =
    varianceVal < 0
      ? "text-red-800"
      : varianceVal > 0
      ? "text-[#253b33]"
      : "text-stone-900";

  return (
    <div className="space-y-6">
      <PageHeader
        title="今日總覽"
        subtitle={`${formatTodayDateHK()} · 11類庫存 · ${skus.length}個品項`}
        action={
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => onNavigate("/inventory")}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-sm font-medium bg-white hover:bg-stone-100 text-stone-800 border border-stone-300 rounded-sm transition-colors whitespace-nowrap"
            >
              <TableProperties className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>庫存總表</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate("/intake")}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] text-white rounded-sm transition-colors whitespace-nowrap"
            >
              <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>影相入貨</span>
            </button>
          </div>
        }
      />

      {/* Zero-Baseline Guidance Banner (shown until opening stock / unit prices are entered) */}
      {stockVal === 0 && (
        <section
          aria-label="期初庫存錄入指引"
          className="bg-white border border-stone-200 border-l-4 border-l-[#ab8c5c] rounded-sm p-4 md:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        >
          <div className="space-y-1 min-w-0">
            <div className="text-sm font-semibold text-stone-900">
              已載入農圃飯店 11 類共 {skus.length} 項貨品清單（現為零基準）
            </div>
            <p className="text-xs text-stone-600 leading-relaxed">
              現有清單的帳面數量與單價均已清零待錄入。請前往「庫存總表」即時編輯單價與期初存量，或直接於「實物盤點」逐類點算並同步更新帳面庫存。
            </p>
          </div>
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate("/inventory")}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#253b33] hover:bg-[#1b2c26] text-white rounded-sm transition-colors whitespace-nowrap"
            >
              <TableProperties className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>前往庫存總表</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate("/count")}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-stone-50 hover:bg-stone-100 text-stone-800 border border-stone-300 rounded-sm transition-colors whitespace-nowrap"
            >
              <Scale className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>前往實物盤點</span>
            </button>
          </div>
        </section>
      )}

      {/* 4 KPI Cards — Mobile 2x2, PC 1x4 */}
      <section aria-label="關鍵庫存指標" className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <button
          type="button"
          onClick={() => onNavigate("/inventory")}
          className="text-left bg-white border border-stone-200 hover:border-stone-400 rounded-sm p-4 transition-colors"
        >
          <div className="text-xs text-stone-500">庫存總值</div>
          <div className="mt-2 text-xl md:text-2xl font-semibold text-stone-900 tabular-nums">
            {formatHKD(stockVal)}
          </div>
          <div className="mt-1 text-xs text-stone-500 tabular-nums">
            已錄價 {pricedCount} / {skus.length} 項
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("/count")}
          className="text-left bg-white border border-stone-200 hover:border-stone-400 rounded-sm p-4 transition-colors"
        >
          <div className="text-xs text-stone-500">最新盤點差異</div>
          <div className={`mt-2 text-xl md:text-2xl font-semibold tabular-nums ${varianceColorClass}`}>
            {formatSignedHKD(varianceVal)}
          </div>
          <div className="mt-1 text-xs text-stone-500">
            {!latestCount
              ? "尚未提交盤點"
              : varianceVal < 0
              ? "盤虧需核對"
              : varianceVal > 0
              ? "盤盈記錄"
              : "帳實相符"}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("/manual-intake")}
          className="text-left bg-white border border-stone-200 hover:border-stone-400 rounded-sm p-4 transition-colors"
        >
          <div className="text-xs text-stone-500">低於安全存量</div>
          <div
            className={`mt-2 text-xl md:text-2xl font-semibold tabular-nums ${
              lowItems.length > 0 ? "text-red-800" : "text-stone-900"
            }`}
          >
            {lowItems.length} 項
          </div>
          <div className="mt-1 text-xs text-stone-500">
            {lowItems.length > 0 ? "建議儘快補貨" : "存量正常"}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("/soak")}
          className="text-left bg-white border border-stone-200 hover:border-stone-400 rounded-sm p-4 transition-colors"
        >
          <div className="text-xs text-stone-500">出成率異常</div>
          <div
            className={`mt-2 text-xl md:text-2xl font-semibold tabular-nums ${
              abnormalBatches.length > 0 ? "text-red-800" : "text-stone-900"
            }`}
          >
            {abnormalBatches.length} 批
          </div>
          <div className="mt-1 text-xs text-stone-500">低於標準 90%</div>
        </button>
      </section>

      {/* 2 Charts — Mobile stacked, PC side-by-side */}
      <section aria-label="庫存與成本圖表" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-stone-200 rounded-sm p-4 md:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
            <SectionLabel>
              {stockVal > 0 ? "各類庫存值（HKD）" : "各類品項分佈（項）"}
            </SectionLabel>
            <span className="text-xs text-stone-500">
              {stockVal > 0 ? "按 11 類庫存分類" : "錄入單價與存量後切換為港幣總值"}
            </span>
          </div>
          <div className="h-[340px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={catData}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fill: "#78716c", fontSize: 11 }}
                  axisLine={{ stroke: "#d6d3d1" }}
                  tickLine={false}
                  allowDecimals={false}
                  tickFormatter={(v: number) =>
                    stockVal > 0
                      ? v >= 1000
                        ? `$${Math.round(v / 1000)}k`
                        : `$${v}`
                      : `${v}`
                  }
                />
                <YAxis
                  type="category"
                  dataKey="category"
                  width={48}
                  interval={0}
                  tick={{ fill: "#57534e", fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value) =>
                    stockVal > 0
                      ? [formatHKD(Number(value ?? 0)), "庫存總值"]
                      : [`${Number(value ?? 0)} 項`, "品項數目"]
                  }
                  contentStyle={{
                    backgroundColor: "#ffffff",
                    border: "1px solid #d6d3d1",
                    borderRadius: "2px",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  dataKey={stockVal > 0 ? "value" : "count"}
                  fill="#253b33"
                  radius={[0, 2, 2, 0]}
                  barSize={18}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-stone-200 rounded-sm p-4 md:p-5 flex flex-col">
          <div className="flex items-baseline justify-between mb-4">
            <SectionLabel>每月用量成本（HKD）</SectionLabel>
            <span className="text-xs text-stone-500">月度趨勢</span>
          </div>
          {monthlyUsage.length === 0 ? (
            <div className="flex-1 min-h-[260px] flex flex-col items-center justify-center text-center px-6 py-8 bg-[#f8f6f0] border border-dashed border-stone-300 rounded-sm space-y-2">
              <div className="text-sm font-medium text-stone-800">暫未累積月度用量紀錄</div>
              <p className="text-xs text-stone-500 max-w-xs leading-relaxed">
                完成入貨單登記及月結盤點後，系統將按月自動統計並繪製用量成本趨勢線。
              </p>
            </div>
          ) : (
            <div className="h-[340px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlyUsage} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fill: "#57534e", fontSize: 12 }}
                    axisLine={{ stroke: "#d6d3d1" }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "#78716c", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={56}
                    tickFormatter={(v: number) => `$${Math.round(v / 1000)}k`}
                  />
                  <Tooltip
                    formatter={(value) => [formatHKD(Number(value ?? 0)), "月用量成本"]}
                    contentStyle={{
                      backgroundColor: "#ffffff",
                      border: "1px solid #d6d3d1",
                      borderRadius: "2px",
                      fontSize: "12px",
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="cost"
                    stroke="#991b1b"
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: "#991b1b", strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: "#991b1b" }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Follow-up Action List */}
      <section aria-label="需要跟進清單" className="bg-white border border-stone-200 rounded-sm">
        <div className="px-4 md:px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
          <SectionLabel>需要跟進</SectionLabel>
          <span className="text-xs text-stone-500 tabular-nums">
            共 {lowItems.length + abnormalBatches.length} 項提醒
          </span>
        </div>

        {lowItems.length === 0 && abnormalBatches.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-stone-500">
            目前全部品項存量及浸發出成率均處於正常水平，暫無急需跟進項目。
          </div>
        ) : (
          <ul className="divide-y divide-stone-200">
            {lowItems.map((sku) => (
              <li key={`low-${sku.id}`}>
                <button
                  type="button"
                  onClick={() => onNavigate("/manual-intake")}
                  className="w-full px-4 md:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-stone-50 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ArrowDownRight className="w-4 h-4 text-red-800 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-stone-900 truncate">
                        {sku.name}
                      </div>
                      <div className="text-xs text-stone-500">
                        {sku.category} · 低於安全存量
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-sm font-medium text-red-800 tabular-nums">
                      {formatWeight(sku.theoreticalQty)} / {formatWeight(sku.minQty)} {sku.unit}
                    </span>
                    <ArrowRight className="w-4 h-4 text-stone-400" aria-hidden="true" />
                  </div>
                </button>
              </li>
            ))}

            {abnormalBatches.map((batch) => {
              const sku = skuMap.get(batch.skuId);
              const rate = yieldRate(batch);
              return (
                <li key={`abn-${batch.id}`}>
                  <button
                    type="button"
                    onClick={() => onNavigate("/soak")}
                    className="w-full px-4 md:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-stone-50 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Droplets className="w-4 h-4 text-red-800 shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-stone-900 truncate">
                          批次 {batch.batchNo} · {sku?.name ?? "未知品項"}
                        </div>
                        <div className="text-xs text-stone-500">
                          出成率偏低 · 標準 {sku ? `${sku.yieldStd.toFixed(1)}x` : "—"}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-sm font-medium text-red-800 tabular-nums">
                        {rate !== null ? `${rate.toFixed(2)}x` : "—"}
                      </span>
                      <ArrowRight className="w-4 h-4 text-stone-400" aria-hidden="true" />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
