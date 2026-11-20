import { useEffect, useRef, useState } from "react";
import { Loader2, Send } from "lucide-react";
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
import { CHAT_SUGGESTIONS, streamInventoryChat } from "../../lib/api";
import { categoryTotals, formatHKD } from "../../lib/calc";
import { useInventoryStore } from "../../lib/store";
import { PageHeader } from "../ui/PageHeader";

type ChartHint = "category-bar" | "monthly-line" | null;

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  chartHint?: ChartHint;
  isFallback?: boolean;
}

function detectChartHint(question: string): ChartHint {
  if (question.includes("花膠") || question.includes("今個月") || question.includes("成本")) {
    return "monthly-line";
  }
  if (question.includes("鮑魚") || question.includes("庫存") || question.includes("幾多貨")) {
    return "category-bar";
  }
  return null;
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

  const catData = categoryTotals(skus);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isStreaming) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: trimmed,
    };

    const assistantId = `asst-${Date.now() + 1}`;
    const chartHint = detectChartHint(trimmed);

    const historyForApi = [
      ...messages
        .filter((m) => m.id !== "welcome")
        .map((m) => ({ role: m.role, content: m.content })),
      { role: "user" as const, content: trimmed },
    ];

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: "assistant", content: "", chartHint },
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
      setMessages((prev) => prev.filter((m) => m.id !== assistantId));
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
      <div
        aria-live="polite"
        className="flex-1 py-5 space-y-4 overflow-y-auto"
      >
        {messages.map((msg) => {
          const isUser = msg.role === "user";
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
                    {msg.content}
                  </div>
                )}

                {/* Optional Inline Mini-Chart */}
                {!isUser && msg.content && msg.chartHint === "category-bar" && (
                  <div className="mt-4 pt-3 border-t border-stone-200">
                    <div className="text-xs text-[#ab8c5c] mb-2">
                      現時各類庫存總值（HKD）
                    </div>
                    <div className="h-44 w-full min-w-[240px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={catData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
                          <XAxis dataKey="category" tick={{ fontSize: 11, fill: "#57534e" }} />
                          <YAxis
                            width={48}
                            tick={{ fontSize: 10, fill: "#78716c" }}
                            tickFormatter={(v: number) => `$${Math.round(v / 1000)}k`}
                          />
                          <Tooltip
                            formatter={(v) => [formatHKD(Number(v ?? 0)), "庫存總值"]}
                          />
                          <Bar dataKey="value" fill="#253b33" radius={[2, 2, 0, 0]} maxBarSize={36} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {!isUser && msg.content && msg.chartHint === "monthly-line" && (
                  <div className="mt-4 pt-3 border-t border-stone-200">
                    <div className="text-xs text-[#ab8c5c] mb-2">
                      近六個月用量成本走勢（HKD）
                    </div>
                    <div className="h-44 w-full min-w-[240px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={monthlyUsage}
                          margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
                          <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#57534e" }} />
                          <YAxis
                            width={48}
                            tick={{ fontSize: 10, fill: "#78716c" }}
                            tickFormatter={(v: number) => `$${Math.round(v / 1000)}k`}
                          />
                          <Tooltip
                            formatter={(v) => [formatHKD(Number(v ?? 0)), "月用量成本"]}
                          />
                          <Line
                            type="monotone"
                            dataKey="cost"
                            stroke="#991b1b"
                            strokeWidth={2}
                            dot={{ r: 3, fill: "#991b1b", strokeWidth: 0 }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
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
