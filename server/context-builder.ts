import {
  abnormalSoakBatches,
  accountTotals,
  categoryTotals,
  isLowStock,
  isYieldAbnormal,
  lowStockSkus,
  round2,
  stockValue,
  totalStockValue,
  totalVarianceValue,
  varianceQty,
  varianceValue,
  yieldRate,
} from "../src/lib/calc.ts";
import type { InventoryState } from "../src/lib/schemas.ts";

export interface ChatContextDocument {
  note: string;
  summary: {
    totalStockValueHKD: number;
    totalItems: number;
    pricedItems: number;
    lowStockCount: number;
    abnormalSoakCount: number;
    latestCountDate: string | null;
    latestCountTotalVarianceHKD: number;
  };
  accountSummary: {
    accountId: string;
    description: string;
    totalValueHKD: number;
    itemCount: number;
  }[];
  categorySummary: {
    category: string;
    accountId: string;
    totalValueHKD: number;
    itemCount: number;
  }[];
  items: {
    id: string;
    itemCode: string;
    name: string;
    category: string;
    accountId: string;
    unit: string;
    theoreticalQty: number;
    minQty: number;
    isLowStock: boolean;
    unitPriceHKD: number;
    stockValueHKD: number;
    yieldStd: number;
    headCount?: number;
    lastIntakeDate: string | null;
    lastIntakeQty: number | null;
    lastIntakeUnitPriceHKD: number | null;
  }[];
  intakes: {
    date: string;
    supplier: string;
    source: "ocr" | "manual";
    invoiceNo: string | null;
    totalHKD: number;
    lines: {
      itemName: string;
      qty: number;
      unit: string;
      unitPriceHKD: number;
    }[];
  }[];
  soaks: {
    batchNo: string;
    itemName: string;
    unit: string;
    dryWeight: number;
    wetWeight: number | null;
    yieldRate: number | null;
    yieldStd: number | null;
    isAbnormal: boolean;
    startedAt: string;
    finishedAt: string | null;
  }[];
  latestStockCount: {
    date: string;
    totalVarianceHKD: number;
    variances: {
      itemName: string;
      category: string;
      unit: string;
      theoreticalQty: number;
      actualQty: number;
      varianceQty: number;
      varianceValueHKD: number;
    }[];
  } | null;
  monthlyUsage: {
    month: string;
    totalCostHKD: number;
    fishMawCostHKD: number;
  }[];
}

export function buildChatContext(state: InventoryState): ChatContextDocument {
  const skuMap = new Map(state.skus.map((s) => [s.id, s]));
  const latestCount = state.counts[0];
  const lowItems = lowStockSkus(state.skus);
  const abnormalBatches = abnormalSoakBatches(state.soaks, state.skus);

  const latestIntakeBySku = new Map<
    string,
    { date: string; qty: number; unitPrice: number }
  >();
  for (const intake of state.intakes) {
    for (const line of intake.lines) {
      if (line.skuId && !latestIntakeBySku.has(line.skuId)) {
        latestIntakeBySku.set(line.skuId, {
          date: intake.date,
          qty: line.qty,
          unitPrice: line.unitPrice,
        });
      }
    }
  }

  const items = state.skus.map((sku) => {
    const lastIntake = latestIntakeBySku.get(sku.id);
    return {
      id: sku.id,
      itemCode: sku.itemCode,
      name: sku.name,
      category: sku.category,
      accountId: sku.accountId,
      unit: sku.unit,
      theoreticalQty: sku.theoreticalQty,
      minQty: sku.minQty,
      isLowStock: isLowStock(sku),
      unitPriceHKD: sku.unitPrice,
      stockValueHKD: stockValue(sku),
      yieldStd: sku.yieldStd,
      ...(sku.headCount !== undefined ? { headCount: sku.headCount } : {}),
      lastIntakeDate: lastIntake?.date ?? null,
      lastIntakeQty: lastIntake?.qty ?? null,
      lastIntakeUnitPriceHKD: lastIntake?.unitPrice ?? null,
    };
  });

  const intakes = state.intakes.slice(0, 20).map((intake) => ({
    date: intake.date,
    supplier: intake.supplier,
    source: intake.source,
    invoiceNo: intake.invoiceNo ?? null,
    totalHKD: intake.total,
    lines: intake.lines.map((line) => ({
      itemName: (line.skuId ? skuMap.get(line.skuId)?.name : null) ?? line.rawName,
      qty: line.qty,
      unit: line.unit,
      unitPriceHKD: line.unitPrice,
    })),
  }));

  const soaks = state.soaks.slice(0, 25).map((batch) => {
    const sku = skuMap.get(batch.skuId);
    const rate = yieldRate(batch);
    return {
      batchNo: batch.batchNo,
      itemName: sku?.name ?? "未知品項",
      unit: sku?.unit ?? "斤",
      dryWeight: batch.dryWeight,
      wetWeight: batch.wetWeight,
      yieldRate: rate !== null ? round2(rate) : null,
      yieldStd: sku?.yieldStd ?? null,
      isAbnormal: isYieldAbnormal(batch, sku),
      startedAt: batch.startedAt,
      finishedAt: batch.finishedAt ?? null,
    };
  });

  let latestStockCount: ChatContextDocument["latestStockCount"] = null;
  if (latestCount) {
    const variances = latestCount.items
      .map((item) => {
        const sku = skuMap.get(item.skuId);
        if (!sku) return null;
        const diffQty = varianceQty(sku, item.actualQty);
        const diffVal = varianceValue(sku, item.actualQty);
        return {
          itemName: sku.name,
          category: sku.category,
          unit: sku.unit,
          theoreticalQty: sku.theoreticalQty,
          actualQty: item.actualQty,
          varianceQty: diffQty,
          varianceValueHKD: diffVal,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null && Math.abs(x.varianceQty) > 0)
      .sort((a, b) => Math.abs(b.varianceValueHKD) - Math.abs(a.varianceValueHKD));

    latestStockCount = {
      date: latestCount.date,
      totalVarianceHKD: totalVarianceValue(state.skus, latestCount),
      variances,
    };
  }

  return {
    note: "以下為農圃飯店即時庫存數據（涵蓋11類貨品及14個會計科目），金額單位為港幣 HKD。面向用家回覆統一稱呼為「品項」，切勿顯示英文 SKU。",
    summary: {
      totalStockValueHKD: totalStockValue(state.skus),
      totalItems: state.skus.length,
      pricedItems: state.skus.filter((s) => s.unitPrice > 0).length,
      lowStockCount: lowItems.length,
      abnormalSoakCount: abnormalBatches.length,
      latestCountDate: latestCount?.date ?? null,
      latestCountTotalVarianceHKD: totalVarianceValue(state.skus, latestCount),
    },
    accountSummary: accountTotals(state.skus).map((a) => ({
      accountId: a.accountId,
      description: a.description,
      totalValueHKD: a.value,
      itemCount: a.count,
    })),
    categorySummary: categoryTotals(state.skus).map((c) => ({
      category: c.category,
      accountId: c.accountId,
      totalValueHKD: c.value,
      itemCount: c.count,
    })),
    items,
    intakes,
    soaks,
    latestStockCount,
    monthlyUsage: state.monthlyUsage.map((m) => ({
      month: m.month,
      totalCostHKD: m.cost,
      fishMawCostHKD: m.mawCost,
    })),
  };
}

function replaceLast(haystack: string, needle: string, replacement: string): string {
  const idx = haystack.lastIndexOf(needle);
  if (idx === -1) return haystack;
  return haystack.slice(0, idx) + replacement + haystack.slice(idx + needle.length);
}

export function renderChatSystemPrompt(
  template: string,
  today: string,
  state: InventoryState
): string {
  const contextJson = JSON.stringify(buildChatContext(state), null, 2);
  let rendered = replaceLast(template, "{{TODAY}}", today);
  if (rendered.lastIndexOf("{{CONTEXT}}") !== -1) {
    rendered = replaceLast(rendered, "{{CONTEXT}}", contextJson);
  } else {
    rendered = `${rendered}\n\n今日日期：${today}\n數據：\n${contextJson}`;
  }
  return rendered;
}
