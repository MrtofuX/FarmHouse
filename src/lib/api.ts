import ocrSampleMock from "../../mocks/ocr-sample.json";
import chatFallbackMock from "../../mocks/chat-fallback.json";
import { ocrResponseSchema } from "./schemas";
import type { MonthlyUsagePoint, OcrResponse, Sku, SoakBatch, StockCount } from "./schemas";
import {
  abnormalSoakBatches,
  formatHKD,
  formatSignedHKD,
  formatWeight,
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

export function getDemoOcrSample(): OcrResponse {
  return ocrResponseSchema.parse(ocrSampleMock);
}

export async function requestInvoiceOcr(params: {
  imageBlob: Blob;
  skus: Pick<Sku, "id" | "name" | "category" | "unit">[];
  passcode: string;
}): Promise<ApiCallOutcome<OcrResponse>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const formData = new FormData();
    formData.append("image", params.imageBlob, "invoice.jpg");
    formData.append("skus", JSON.stringify(params.skus));

    const headers: Record<string, string> = {
      "x-session-id": getSessionId(),
    };
    if (params.passcode) {
      headers["x-demo-passcode"] = params.passcode;
    }

    const res = await fetch("/api/ocr", {
      method: "POST",
      headers,
      body: formData,
      signal: controller.signal,
    });

    if (res.status === 401) {
      return { ok: false, status: 401, message: "請輸入正確的 Demo 密碼" };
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

    const json = await res.json();
    const parsed = ocrResponseSchema.safeParse(json);
    if (!parsed.success) {
      return {
        ok: true,
        data: getDemoOcrSample(),
        isFallback: true,
        reason: "AI 回傳格式異常，已顯示示範結果",
      };
    }

    return { ok: true, data: parsed.data, isFallback: false };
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

/**
 * Generates an accurate fallback response computed directly from current live store context
 * when the API is offline, rate-limited, or times out (>20s).
 */
export function buildContextAwareFallback(
  question: string,
  context: ChatContextPayload
): string {
  const q = question.trim();

  if (q.includes("花膠")) {
    const mawSkus = context.skus.filter((s) => s.category === "花膠");
    const latestMonth = context.monthlyUsage[context.monthlyUsage.length - 1];
    const abnormalMaw = abnormalSoakBatches(context.soaks, context.skus).filter((b) =>
      mawSkus.some((s) => s.id === b.skuId)
    );
    const lines = mawSkus.map(
      (s) =>
        `- ${s.name}：理論庫存 ${formatWeight(s.theoreticalQty)} ${s.unit}，單價 ${formatHKD(
          s.unitPrice
        )}／${s.unit}，存貨值 ${formatHKD(stockValue(s))}`
    );
    const abnormalNote =
      abnormalMaw.length > 0
        ? `\n\n異常提醒：批次 ${abnormalMaw[0].batchNo} 出成率為 ${(
            yieldRate(abnormalMaw[0]) ?? 0
          ).toFixed(2)}x，低於標準 90%，建議廚房覆核浸發水溫及時間。`
        : "";
    return `根據目前示範數據，${latestMonth?.month ?? "本月"}花膠類用量成本約為 ${formatHKD(
      latestMonth?.mawCost ?? 46800
    )}。\n\n現時花膠品項庫存（共 ${mawSkus.length} 個品項）：\n${lines.join("\n")}${abnormalNote}`;
  }

  if (q.includes("鮑魚")) {
    const abaloneSkus = context.skus.filter((s) => s.category === "鮑魚");
    const total = totalStockValue(abaloneSkus);
    const lines = abaloneSkus.map((s) => {
      const lowNote = s.theoreticalQty < s.minQty ? "（低於安全存量，建議補貨）" : "";
      return `- ${s.name}：${formatWeight(s.theoreticalQty)} ${s.unit}（安全存量 ${formatWeight(
        s.minQty
      )} ${s.unit}），存貨值 ${formatHKD(stockValue(s))}${lowNote}`;
    });
    return `現時鮑魚類共有 ${abaloneSkus.length} 個品項，庫存總值 ${formatHKD(
      total
    )}：\n\n${lines.join("\n")}`;
  }

  if (q.includes("差異") || q.includes("盤點")) {
    const latest = context.counts[0];
    const totalVar = totalVarianceValue(context.skus, latest);
    const skuMap = new Map(context.skus.map((s) => [s.id, s]));
    const diffs = (latest?.items ?? [])
      .map((item) => {
        const sku = skuMap.get(item.skuId);
        if (!sku) return null;
        const diffQty = Math.round((item.actualQty - sku.theoreticalQty) * 100) / 100;
        if (Math.abs(diffQty) < 0.001) return null;
        const diffVal = Math.round(diffQty * sku.unitPrice);
        return { sku, diffQty, diffVal };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => a.diffVal - b.diffVal);

    if (diffs.length === 0) {
      return "最新一次盤點全部品項均無明顯差異，帳實相符。";
    }

    const lines = diffs.slice(0, 5).map(
      (d) =>
        `- ${d.sku.name}：差異 ${d.diffQty > 0 ? "+" : ""}${d.diffQty.toFixed(1)} ${
          d.sku.unit
        }（${formatSignedHKD(d.diffVal)}）`
    );
    return `最新一次盤點（${latest?.date ?? "本月"}）總差異金額為 ${formatSignedHKD(
      totalVar
    )}，主要差異品項如下：\n\n${lines.join(
      "\n"
    )}\n\n建議優先核對負差異較大品項的出倉領料及浸發前過磅記錄。`;
  }

  const totalVal = totalStockValue(context.skus);
  const lowItems = lowStockSkus(context.skus);
  const abnormal = abnormalSoakBatches(context.soaks, context.skus);
  return `現時系統追蹤 ${context.skus.length} 個品項，庫存總值 ${formatHKD(
    totalVal
  )}。\n\n- 低於安全存量品項：${lowItems.length} 項${
    lowItems.length > 0 ? `（${lowItems.map((s) => s.name).join("、")}）` : ""
  }\n- 出成率異常批次：${abnormal.length} 批${
    abnormal.length > 0 ? `（${abnormal.map((b) => b.batchNo).join("、")}）` : ""
  }\n\n如需查詢特定品項，可直接輸入「鮑魚」、「花膠」或「盤點差異」。`;
}

export async function streamInventoryChat(params: {
  messages: { role: "user" | "assistant"; content: string }[];
  context: ChatContextPayload;
  passcode: string;
  onChunk: (text: string) => void;
}): Promise<ApiCallOutcome<string>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-session-id": getSessionId(),
    };
    if (params.passcode) {
      headers["x-demo-passcode"] = params.passcode;
    }

    const res = await fetch("/api/chat", {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages: params.messages,
        context: params.context,
      }),
      signal: controller.signal,
    });

    if (res.status === 401) {
      return { ok: false, status: 401, message: "請輸入正確的 Demo 密碼" };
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
