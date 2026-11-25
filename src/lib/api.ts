import ocrSampleMock from "../../mocks/ocr-sample.json";
import chatFallbackMock from "../../mocks/chat-fallback.json";
import type {
  MonthlyUsagePoint,
  OcrReviewPayload,
  Sku,
  SoakBatch,
  StockCount,
} from "./schemas";
import {
  abnormalSoakBatches,
  categoryTotals,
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

export function getDemoOcrSample(): OcrReviewPayload {
  const sample = ocrSampleMock as OcrReviewPayload;
  return {
    ...sample,
    lines: sample.lines.map((l) => ({
      ...l,
      fieldConfidence: { ...l.fieldConfidence },
    })),
    checks: { ...sample.checks },
    warnings: [...sample.warnings],
  };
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
  passcode: string;
}): Promise<ApiCallOutcome<OcrReviewPayload>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const formData = new FormData();
    formData.append("image", params.imageBlob, "invoice.jpg");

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

  if (q.includes("花膠")) {
    const mawSkus = context.skus.filter((s) => s.category === "花膠");
    const latestMonth = context.monthlyUsage[context.monthlyUsage.length - 1];
    const abnormalMaw = abnormalSoakBatches(context.soaks, context.skus).filter(
      (b) => mawSkus.some((s) => s.id === b.skuId)
    );
    const lines = mawSkus.map(
      (s) =>
        `- ${s.name}：${formatWeight(s.theoreticalQty)}${s.unit} × ${formatHKD(
          s.unitPrice
        )} = ${formatHKD(stockValue(s))}`
    );
    const abnormalNote =
      abnormalMaw.length > 0
        ? `\n- 異常提醒：批次 ${abnormalMaw[0].batchNo} 出成率為 ${(
            yieldRate(abnormalMaw[0]) ?? 0
          ).toFixed(2)}x，低於標準 90%，建議覆核浸發工序。`
        : "";
    const chartBlock = JSON.stringify({
      type: "line",
      title: "近六個月花膠用量成本（HKD）",
      x: context.monthlyUsage.map((m) => m.month),
      series: [
        {
          name: "花膠用量成本(HKD)",
          data: context.monthlyUsage.map((m) => m.mawCost),
        },
      ],
    });
    return `${latestMonth?.month ?? "今個月"}花膠用量成本約為 ${formatHKD(
      latestMonth?.mawCost ?? 46800
    )}，現有 ${mawSkus.length} 個花膠品項：\n${lines.join(
      "\n"
    )}${abnormalNote}\n\n<chart>\n${chartBlock}\n</chart>`;
  }

  if (q.includes("鮑魚")) {
    const abaloneSkus = context.skus.filter((s) => s.category === "鮑魚");
    const total = totalStockValue(abaloneSkus);
    const lines = abaloneSkus.map((s) => {
      const lowNote = s.theoreticalQty < s.minQty ? "（低於安全存量，建議補貨）" : "";
      return `- ${s.name}：${formatWeight(s.theoreticalQty)}${s.unit} × ${formatHKD(
        s.unitPrice
      )} = ${formatHKD(stockValue(s))}${lowNote}`;
    });
    const catTotals = categoryTotals(context.skus);
    const chartBlock = JSON.stringify({
      type: "bar",
      title: "各類乾貨現存庫存值（HKD）",
      x: catTotals.map((c) => c.category),
      series: [
        {
          name: "庫存總值(HKD)",
          data: catTotals.map((c) => c.value),
        },
      ],
    });
    return `鮑魚類現有 ${abaloneSkus.length} 個品項，庫存總值 ${formatHKD(
      total
    )}：\n${lines.join("\n")}\n\n<chart>\n${chartBlock}\n</chart>`;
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
      .sort((a, b) => Math.abs(b.diffVal) - Math.abs(a.diffVal));

    if (diffs.length === 0) {
      return "最新一次盤點全部品項均無明顯差異，帳實相符。";
    }

    const top3 = diffs.slice(0, 3);
    const lines = top3.map(
      (d) =>
        `- ${d.sku.name}：差異 ${d.diffQty > 0 ? "+" : ""}${d.diffQty.toFixed(1)}${
          d.sku.unit
        } × ${formatHKD(d.sku.unitPrice)} = ${formatSignedHKD(d.diffVal)}`
    );
    return `最新一次盤點（${latest?.date ?? "本月"}）總差異為 ${formatSignedHKD(
      totalVar
    )}，差異金額最大嘅 3 個品項：\n${lines.join(
      "\n"
    )}\n- 建議優先核對負差異較大品項嘅出倉領料及浸發前過磅記錄。`;
  }

  const totalVal = totalStockValue(context.skus);
  const lowItems = lowStockSkus(context.skus);
  const abnormal = abnormalSoakBatches(context.soaks, context.skus);
  return `系統目前追蹤 ${context.skus.length} 個品項，庫存總值 ${formatHKD(
    totalVal
  )}：\n- 低於安全存量：${lowItems.length} 項${
    lowItems.length > 0 ? `（${lowItems.map((s) => s.name).join("、")}）` : ""
  }\n- 出成率異常批次：${abnormal.length} 批${
    abnormal.length > 0 ? `（${abnormal.map((b) => b.batchNo).join("、")}）` : ""
  }\n- 如需查詢特定品項或趨勢，可直接輸入「鮑魚」、「花膠」或「盤點差異」。`;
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

    // B4: Thin payload — server injects authoritative context from inventoryRepository
    const res = await fetch("/api/chat", {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages: params.messages,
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
