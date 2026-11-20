import { ArrowDownRight, ArrowRight, Camera, Droplets } from "lucide-react";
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
import type { AppRoute } from "../../lib/router";
import { useInventoryStore } from "../../lib/store";
import { PageHeader } from "../ui/PageHeader";
import { SectionLabel } from "../ui/SectionLabel";

interface DashboardPageProps {
  onNavigate: (route: AppRoute) => void;
}

function formatTodayDateHK(): string {
  const now = new Date();
  return `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日`;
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
        subtitle={`${formatTodayDateHK()} · 4類珍貴乾貨 · ${skus.length}個品項 · 示範數據（假設值）`}
        action={
          <button
            type="button"
            onClick={() => onNavigate("/intake")}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#253b33] hover:bg-[#1b2c26] text-white rounded-sm transition-colors whitespace-nowrap w-full sm:w-auto"
          >
            <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>影相入貨</span>
          </button>
        }
      />

      {/* 4 KPI Cards — Mobile 2x2, PC 1x4 */}
      <section aria-label="關鍵庫存指標" className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <div className="bg-white border border-stone-200 rounded-sm p-4">
          <div className="text-xs text-stone-500">庫存總值</div>
          <div className="mt-2 text-xl md:text-2xl font-semibold text-stone-900 tabular-nums">
            {formatHKD(stockVal)}
          </div>
          <div className="mt-1 text-xs text-stone-500 tabular-nums">
            共 {skus.length} 個品項
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate("/count")}
          className="text-left bg-white border border-stone-200 hover:border-stone-400 rounded-sm p-4 transition-colors"
        >
          <div className="text-xs text-stone-500">本月盤點差異</div>
          <div className={`mt-2 text-xl md:text-2xl font-semibold tabular-nums ${varianceColorClass}`}>
            {formatSignedHKD(varianceVal)}
          </div>
          <div className="mt-1 text-xs text-stone-500">
            {varianceVal < 0 ? "盤虧需核對" : varianceVal > 0 ? "盤盈記錄" : "帳實相符"}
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
            {lowItems.length > 0 ? "建議儘快補貨" : "存量充足"}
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
          <div className="flex items-baseline justify-between mb-4">
            <SectionLabel>各類庫存值（HKD）</SectionLabel>
            <span className="text-xs text-stone-500">按四大乾貨分類</span>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={catData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
                <XAxis
                  dataKey="category"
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
                  formatter={(value) => [formatHKD(Number(value ?? 0)), "庫存總值"]}
                  contentStyle={{
                    backgroundColor: "#ffffff",
                    border: "1px solid #d6d3d1",
                    borderRadius: "2px",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="value" fill="#253b33" radius={[2, 2, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-stone-200 rounded-sm p-4 md:p-5">
          <div className="flex items-baseline justify-between mb-4">
            <SectionLabel>每月用量成本（HKD）</SectionLabel>
            <span className="text-xs text-stone-500">近六個月趨勢</span>
          </div>
          <div className="h-60 w-full">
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
