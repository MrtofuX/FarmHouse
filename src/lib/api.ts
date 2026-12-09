import chatFallbackMock from "../../mocks/chat-fallback.json";
import {
  DECEMBER_DEMO_INVOICES,
  matchOcrLinesToLiveSkus,
  type DemoOcrInvoiceOption,
} from "./data/december-invoices";
import {
  CATEGORIES,
  type Category,
  type MonthlyUsagePoint,
  type OcrReviewPayload,
  type Sku,
  type SoakBatch,
  type StockCount,
} from "./schemas";
import {
  abnormalSoakBatches,
  categoryTotals,
  formatHKD,
  formatSignedHKD,
  formatWeight,
  isLowStock,
  lowStockSkus,
  stockValue,
  totalStockValue,
  totalVarianceValue,
  yieldRate,
} from "./calc";

const REQUEST_TIMEOUT_MS = 20_000;
const SESSION_KEY = "farmhouse-session-id";

function getSessionId(): string {
  if (typeof window === "undefined") return "server";
  let id = window.sessionStorage.getItem(SESSION_KEY);
  if (!id) {
    id = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    window.sessionStorage.setItem(SESSION_KEY, id);
  }
  return id;
}

export type ApiCallOutcome<T> =
  | { ok: true; data: T; isFallback: false }
  | { ok: true; data: T; isFallback: true; reason: string }
  | { ok: false; status: 401; message: string };

export type { DemoOcrInvoiceOption };

export function getDemoOcrSamples(): DemoOcrInvoiceOption[] {
  return DECEMBER_DEMO_INVOICES;
}

export function getDemoOcrSample(
  demoId?: string,
  liveSkus: Sku[] = []
): OcrReviewPayload {
  const chosen =
    (demoId
      ? DECEMBER_DEMO_INVOICES.find((inv) => inv.id === demoId)
      : undefined) ?? DECEMBER_DEMO_INVOICES[0];
  return matchOcrLinesToLiveSkus(chosen.payload, liveSkus);
}

function isOcrReviewPayload(value: unknown): value is OcrReviewPayload {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.isInvoice === "boolean" &&
    typeof obj.supplier === "string" &&
    Array.isArray(obj.lines) &&
    Array.isArray(obj.warnings) &&
    typeof obj.computedTotal === "number"
  );
}

export async function requestInvoiceOcr(params: {
  imageBlob: Blob;
}): Promise<ApiCallOutcome<OcrReviewPayload>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const formData = new FormData();
    formData.append("image", params.imageBlob, "invoice.jpg");

    const headers: Record<string, string> = {
      "x-session-id": getSessionId(),
      "X-Requested-With": "fetch",
    };

    const res = await fetch("/api/ocr", {
      method: "POST",
      credentials: "same-origin",
      headers,
      body: formData,
      signal: controller.signal,
    });

    if (res.status === 401) {
      return { ok: false, status: 401, message: "登入已逾時，請重新登入" };
    }

    if (res.status === 429) {
      return {
        ok: true,
        data: getDemoOcrSample(),
        isFallback: true,
        reason: "本時段 AI 呼叫次數已達上限，已切換顯示示範結果",
      };
    }

    if (res.status === 422) {
      return {
        ok: true,
        data: getDemoOcrSample(),
        isFallback: true,
        reason: "單據識別格式不完整，已顯示示範結果供核對（亦可重新拍攝）",
      };
    }

    if (!res.ok) {
      return {
        ok: true,
        data: getDemoOcrSample(),
        isFallback: true,
        reason: "網絡不穩，顯示緊示範結果",
      };
    }

    const json: unknown = await res.json();
    if (!isOcrReviewPayload(json)) {
      return {
        ok: true,
        data: getDemoOcrSample(),
        isFallback: true,
        reason: "AI 回傳格式異常，已顯示示範結果",
      };
    }

    return { ok: true, data: json, isFallback: false };
  } catch {
    return {
      ok: true,
      data: getDemoOcrSample(),
      isFallback: true,
      reason: "網絡不穩或連線逾時，顯示緊示範結果",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export interface ChatContextPayload {
  skus: Sku[];
  soaks: SoakBatch[];
  counts: StockCount[];
  monthlyUsage: MonthlyUsagePoint[];
}

export const CHAT_SUGGESTIONS: string[] = chatFallbackMock.suggestions;

function matchCategoryFromQuestion(question: string): Category | null {
  for (const cat of CATEGORIES) {
    if (question.includes(cat)) return cat;
  }
  if (/茅台|紅酒|白酒|香檳|威士忌|五糧液|酒/.test(question)) return "酒類";
  if (/普洱|鐵觀音|龍井|烏龍|茶/.test(question)) return "茶葉";
  if (/臘腸|潤腸|臘肉|臘鴨/.test(question)) return "臘味";
  if (/魚翅|排翅|散翅|牙揀/.test(question)) return "魚翅";
  if (/石斛|霍山/.test(question)) return "石斛";
  return null;
}

/**
 * Generates an accurate fallback response computed directly from current live store context
 * when the API is offline, rate-limited, or times out (>20s), including valid `<chart>` JSON
 * blocks so the UI rendering path matches live Gemini responses verbatim.
 */
export function buildContextAwareFallback(
  question: string,
  context: ChatContextPayload
): string {
  const q = question.trim();

  if (q.includes("差異") || q.includes("盤點")) {
    const latest = context.counts[0];
    if (!latest) {
      return "系統目前未有已提交的盤點紀錄，請先前往「實物盤點」完成並提交盤點。";
    }
    const totalVar = totalVarianceValue(context.skus, latest);
    const skuMap = new Map(context.skus.map((s) => [s.id, s]));
    const diffs = latest.items
      .map((item) => {
        const sku = skuMap.get(item.skuId);
        if (!sku) return null;
        const diffQty = Math.round((item.actualQty - sku.theoreticalQty) * 100) / 100;
        if (Math.abs(diffQty) < 0.001) return null;
        const diffVal = Math.round(diffQty * sku.unitPrice);
        return { sku, diffQty, diffVal };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => Math.abs(b.diffVal) - Math.abs(a.diffVal));

    if (diffs.length === 0) {
      return `最新一次盤點（${latest.date}）全部品項均無明顯差異，帳實相符。`;
    }

    const top3 = diffs.slice(0, 3);
    const lines = top3.map(
      (d) =>
        `- ${d.sku.itemCode} ${d.sku.name}：差異 ${d.diffQty > 0 ? "+" : ""}${d.diffQty.toFixed(1)}${
          d.sku.unit
        } × ${formatHKD(d.sku.unitPrice)} = ${formatSignedHKD(d.diffVal)}`
    );
    return `最新一次盤點（${latest.date}）總差異為 ${formatSignedHKD(
      totalVar
    )}，差異最大的 ${top3.length} 個品項：\n${lines.join(
      "\n"
    )}\n- 建議優先核對負差異較大品項的出倉領料及浸發前過磅記錄。`;
  }

  const matchedCategory = matchCategoryFromQuestion(q);
  if (matchedCategory) {
    const catSkus = context.skus.filter((s) => s.category === matchedCategory);
    const total = totalStockValue(catSkus);
    const lines = catSkus.slice(0, 10).map((s) => {
      const lowNote = isLowStock(s) ? "（低於安全存量，建議補貨）" : "";
      return `- ${s.itemCode} ${s.name}：${formatWeight(s.theoreticalQty)}${s.unit} × ${formatHKD(
        s.unitPrice
      )} = ${formatHKD(stockValue(s))}${lowNote}`;
    });
    const moreNote =
      catSkus.length > 10 ? `\n- ……以及其餘 ${catSkus.length - 10} 個品項` : "";

    let chartSection = "";
    if (matchedCategory === "花膠" && context.monthlyUsage.length > 0) {
      const chartBlock = JSON.stringify({
        type: "line",
        title: "花膠月度用量成本（HKD）",
        x: context.monthlyUsage.map((m) => m.month),
        series: [
          {
            name: "花膠用量成本(HKD)",
            data: context.monthlyUsage.map((m) => m.mawCost),
          },
        ],
      });
      chartSection = `\n\n<chart>\n${chartBlock}\n</chart>`;
    } else if (totalStockValue(context.skus) > 0) {
      const catTotals = categoryTotals(context.skus).filter((c) => c.value > 0);
      if (catTotals.length > 0) {
        const chartBlock = JSON.stringify({
          type: "bar",
          title: "各類現存庫存值（HKD）",
          x: catTotals.map((c) => c.category),
          series: [
            {
              name: "庫存總值(HKD)",
              data: catTotals.map((c) => c.value),
            },
          ],
        });
        chartSection = `\n\n<chart>\n${chartBlock}\n</chart>`;
      }
    }

    return `${matchedCategory}類現有 ${catSkus.length} 個品項，庫存總值 ${formatHKD(
      total
    )}：\n${lines.join("\n")}${moreNote}${chartSection}`;
  }

  const totalVal = totalStockValue(context.skus);
  const pricedCount = context.skus.filter((s) => s.unitPrice > 0).length;
  const lowItems = lowStockSkus(context.skus);
  const abnormal = abnormalSoakBatches(context.soaks, context.skus);
  return `系統目前追蹤 11 類共 ${context.skus.length} 個品項（已錄單價 ${pricedCount} 項），庫存總值 ${formatHKD(
    totalVal
  )}：\n- 低於安全存量：${lowItems.length} 項${
    lowItems.length > 0 ? `（${lowItems.map((s) => s.name).join("、")}）` : ""
  }\n- 出成率異常批次：${abnormal.length} 批${
    abnormal.length > 0 ? `（${abnormal.map((b) => b.batchNo).join("、")}）` : ""
  }\n- 如需查詢特定類別，可直接輸入「燕窩」、「鮑魚」、「花膠」、「酒類」、「茶葉」或「盤點差異」。`;
}

export async function streamInventoryChat(params: {
  messages: { role: "user" | "assistant"; content: string }[];
  context: ChatContextPayload;
  onChunk: (text: string) => void;
}): Promise<ApiCallOutcome<string>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-session-id": getSessionId(),
      "X-Requested-With": "fetch",
    };

    // B4: Thin payload — server injects authoritative context from inventoryRepository
    const res = await fetch("/api/chat", {
      method: "POST",
      credentials: "same-origin",
      headers,
      body: JSON.stringify({
        messages: params.messages,
      }),
      signal: controller.signal,
    });

    if (res.status === 401) {
      return { ok: false, status: 401, message: "登入已逾時，請重新登入" };
    }

    if (res.status === 429) {
      const lastUserMsg =
        [...params.messages].reverse().find((m) => m.role === "user")?.content ?? "";
      const fallbackText = buildContextAwareFallback(lastUserMsg, params.context);
      params.onChunk(fallbackText);
      return {
        ok: true,
        data: fallbackText,
        isFallback: true,
        reason: "本時段 AI 對話次數已達上限，顯示緊示範結果",
      };
    }

    if (!res.ok || !res.body) {
      const lastUserMsg =
        [...params.messages].reverse().find((m) => m.role === "user")?.content ?? "";
      const fallbackText = buildContextAwareFallback(lastUserMsg, params.context);
      params.onChunk(fallbackText);
      return {
        ok: true,
        data: fallbackText,
        isFallback: true,
        reason: "網絡不穩，顯示緊示範結果",
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let accumulated = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      if (chunk) {
        accumulated += chunk;
        params.onChunk(accumulated);
      }
    }

    accumulated += decoder.decode();
    if (!accumulated.trim()) {
      const lastUserMsg =
        [...params.messages].reverse().find((m) => m.role === "user")?.content ?? "";
      const fallbackText = buildContextAwareFallback(lastUserMsg, params.context);
      params.onChunk(fallbackText);
      return {
        ok: true,
        data: fallbackText,
        isFallback: true,
        reason: "AI 暫未回應，顯示緊示範結果",
      };
    }

    return { ok: true, data: accumulated, isFallback: false };
  } catch {
    const lastUserMsg =
      [...params.messages].reverse().find((m) => m.role === "user")?.content ?? "";
    const fallbackText = buildContextAwareFallback(lastUserMsg, params.context);
    params.onChunk(fallbackText);
    return {
      ok: true,
      data: fallbackText,
      isFallback: true,
      reason: "網絡不穩或連線逾時，顯示緊示範結果",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
