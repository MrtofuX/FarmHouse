import { useEffect, useRef, useState } from "react";
import { Loader2, Send } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CHAT_SUGGESTIONS, streamInventoryChat } from "../../lib/api";
import { formatHKD } from "../../lib/calc";
import { parseAssistantChart, toRechartsData } from "../../lib/chart-parser";
import type { ChatChart } from "../../lib/schemas";
import { useInventoryStore } from "../../lib/store";
import { PageHeader } from "../ui/PageHeader";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  isFallback?: boolean;
}

const BAR_COLORS = ["#253b33", "#ab8c5c", "#57534e", "#991b1b"] as const;
const LINE_COLORS = ["#991b1b", "#253b33", "#ab8c5c", "#57534e"] as const;

function isCurrencyChart(chart: ChatChart): boolean {
  const combined = `${chart.title} ${chart.series.map((s) => s.name).join(" ")}`;
  return /HKD|港幣|金額|總值|成本|差異|單價|\$/i.test(combined);
}

function formatAxisTick(value: number, currency: boolean): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  const prefix = currency ? "$" : "";
  if (abs >= 1000) {
    const k = Math.round((abs / 1000) * 10) / 10;
    return `${sign}${prefix}${k}k`;
  }
  return `${sign}${prefix}${abs}`;
}

function formatTooltipNumber(value: number, currency: boolean): string {
  if (currency) return formatHKD(value);
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function DynamicAssistantChart({ chart }: { chart: ChatChart }) {
  const data = toRechartsData(chart);
  const currency = isCurrencyChart(chart);
  const showLegend = chart.series.length > 1;

  return (
    <div className="mt-4 pt-3 border-t border-stone-200">
      <div className="text-xs font-medium text-[#ab8c5c] mb-2">{chart.title}</div>
      <div className="h-48 w-full min-w-[240px]">
        <ResponsiveContainer width="100%" height="100%">
          {chart.type === "bar" ? (
            <BarChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#57534e" }} />
              <YAxis
                width={52}
                tick={{ fontSize: 10, fill: "#78716c" }}
                tickFormatter={(v: number) => formatAxisTick(v, currency)}
              />
              <Tooltip
                formatter={(val, name) => [
                  formatTooltipNumber(Number(val ?? 0), currency),
                  String(name ?? ""),
                ]}
              />
              {showLegend && <Legend wrapperStyle={{ fontSize: "11px" }} />}
              {chart.series.map((s, idx) => (
                <Bar
                  key={s.name}
                  dataKey={s.name}
                  fill={BAR_COLORS[idx % BAR_COLORS.length]}
                  radius={[2, 2, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          ) : (
            <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#57534e" }} />
              <YAxis
                width={52}
                tick={{ fontSize: 10, fill: "#78716c" }}
                tickFormatter={(v: number) => formatAxisTick(v, currency)}
              />
              <Tooltip
                formatter={(val, name) => [
                  formatTooltipNumber(Number(val ?? 0), currency),
                  String(name ?? ""),
                ]}
              />
              {showLegend && <Legend wrapperStyle={{ fontSize: "11px" }} />}
              {chart.series.map((s, idx) => {
                const color = LINE_COLORS[idx % LINE_COLORS.length];
                return (
                  <Line
                    key={s.name}
                    type="monotone"
                    dataKey={s.name}
                    stroke={color}
                    strokeWidth={2}
                    dot={{ r: 3, fill: color, strokeWidth: 0 }}
                    isAnimationActive={false}
                  />
                );
              })}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function AssistantPage() {
  const skus = useInventoryStore((s) => s.skus);
  const soaks = useInventoryStore((s) => s.soaks);
  const counts = useInventoryStore((s) => s.counts);
  const monthlyUsage = useInventoryStore((s) => s.monthlyUsage);
  const demoPasscode = useInventoryStore((s) => s.demoPasscode);
  const setPasscodeModalOpen = useInventoryStore((s) => s.setPasscodeModalOpen);
  const setFallbackNotice = useInventoryStore((s) => s.setFallbackNotice);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "你好！我係農圃飯店智能庫存助手。你可以直接問我鮑參翅肚各品項庫存、每月用量成本、盤點差異或者浸發出成率，手機可直接用鍵盤廣東話語音輸入。",
    },
  ]);
  const [inputText, setInputText] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isStreaming]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isStreaming) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: trimmed,
    };

    const assistantId = `asst-${Date.now() + 1}`;

    const historyForApi = [
      ...messages
        .filter((m) => m.id !== "welcome")
        .map((m) => {
          const text =
            m.role === "assistant"
              ? parseAssistantChart(m.content).text || m.content
              : m.content;
          return {
            role: m.role,
            content: text.slice(0, 3800),
          };
        }),
      { role: "user" as const, content: trimmed.slice(0, 3800) },
    ].slice(-20);

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: "assistant", content: "" },
    ]);
    setInputText("");
    setIsStreaming(true);

    const outcome = await streamInventoryChat({
      messages: historyForApi,
      context: { skus, soaks, counts, monthlyUsage },
      passcode: demoPasscode,
      onChunk: (partial) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: partial } : m))
        );
      },
    });

    setIsStreaming(false);

    if (!outcome.ok) {
      setMessages((prev) =>
        prev.filter((m) => m.id !== assistantId && m.id !== userMsg.id)
      );
      setInputText(trimmed);
      setPasscodeModalOpen(true);
      return;
    }

    if (outcome.isFallback) {
      setFallbackNotice(outcome.reason);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: outcome.data, isFallback: true }
            : m
        )
      );
    } else {
      setFallbackNotice(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(inputText);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(inputText);
    }
  };

  return (
    <div className="flex flex-col min-h-[calc(100vh-11rem)] md:min-h-[calc(100vh-5rem)]">
      <PageHeader
        title="AI助手"
        subtitle="以即時示範庫存數據回答查詢，支援手機鍵盤廣東話語音輸入"
      />

      {/* Conversation Thread */}
      <div aria-live="polite" className="flex-1 py-5 space-y-4 overflow-y-auto">
        {messages.map((msg) => {
          const isUser = msg.role === "user";
          const parsed = isUser ? null : parseAssistantChart(msg.content);

          return (
            <div
              key={msg.id}
              className={`flex ${isUser ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[92%] md:max-w-[78%] rounded-sm px-4 py-3 text-sm leading-relaxed ${
                  isUser
                    ? "bg-[#253b33] text-white"
                    : "bg-white border border-stone-200 text-stone-900"
                }`}
              >
                {!isUser && msg.content === "" && isStreaming ? (
                  <div className="flex items-center gap-2 text-stone-500">
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>正在分析庫存數據…</span>
                  </div>
                ) : (
                  <div className="whitespace-pre-wrap break-words tabular-nums">
                    {isUser ? msg.content : parsed?.text}
                  </div>
                )}

                {!isUser && parsed?.isChartPending && (
                  <div className="mt-3 pt-2.5 border-t border-stone-200 flex items-center gap-2 text-xs text-stone-500">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>正在繪製圖表…</span>
                  </div>
                )}

                {!isUser && parsed?.chart && (
                  <DynamicAssistantChart chart={parsed.chart} />
                )}

                {!isUser && msg.isFallback && (
                  <div className="mt-2 pt-2 border-t border-stone-100 text-[11px] text-amber-700">
                    示範結果（根據本機最新庫存數據即時計算）
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Suggested Prompts + Sticky Native Input */}
      <div className="sticky bottom-14 md:bottom-0 bg-[#f8f6f0] pt-3 pb-2 border-t border-stone-200 space-y-2.5">
        <div className="flex flex-wrap gap-2" aria-label="建議提問">
          {CHAT_SUGGESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={isStreaming}
              onClick={() => void sendMessage(q)}
              className="px-3 py-1.5 text-xs font-medium text-stone-700 bg-white hover:bg-stone-100 border border-stone-300 rounded-sm transition-colors disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex items-end gap-2">
          <label htmlFor="assistant-textarea" className="sr-only">
            輸入或用鍵盤語音講廣東話提問
          </label>
          <textarea
            id="assistant-textarea"
            rows={1}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="輸入或用鍵盤語音講廣東話…"
            className="flex-1 resize-none px-3.5 py-2.5 bg-white border border-stone-300 rounded-sm text-stone-900 placeholder:text-stone-400 leading-snug max-h-32"
          />
          <button
            type="submit"
            disabled={isStreaming || !inputText.trim()}
            aria-label="送出提問"
            className="h-[46px] px-4 inline-flex items-center justify-center bg-[#253b33] hover:bg-[#1b2c26] disabled:bg-stone-300 disabled:text-stone-500 text-white rounded-sm transition-colors shrink-0"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
