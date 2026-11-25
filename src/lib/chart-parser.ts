import { chatChartSchema } from "./schemas";
import type { ChatChart } from "./schemas";

export interface ParsedChatMessage {
  text: string;
  chart: ChatChart | null;
  isChartPending: boolean;
  chartError: boolean;
}

const COMPLETE_CHART_REGEX = /<chart\b[^>]*>([\s\S]*?)<\/chart>/gi;
const OPEN_CHART_TAG_REGEX = /<chart\b[^>]*>/i;

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

/**
 * Extracts and Zod-validates an optional `<chart>{...}</chart>` block emitted by
 * the AI assistant (per prompts/chat.md), returning clean prose for display.
 *
 * Safely hides partial `<chart>...` tags while streaming so users never see raw JSON.
 */
export function parseAssistantChart(rawContent: string): ParsedChatMessage {
  if (!rawContent) {
    return { text: "", chart: null, isChartPending: false, chartError: false };
  }

  let chart: ChatChart | null = null;
  let chartError = false;

  // 1. Process all closed <chart>...</chart> blocks (use first valid chart)
  let cleaned = rawContent.replace(COMPLETE_CHART_REGEX, (_match, inner: string) => {
    if (chart !== null) return "";
    const jsonCandidate = stripCodeFences(inner);
    try {
      const parsedJson: unknown = JSON.parse(jsonCandidate);
      const validated = chatChartSchema.safeParse(parsedJson);
      if (validated.success) {
        chart = validated.data;
      } else {
        chartError = true;
      }
    } catch {
      chartError = true;
    }
    return "";
  });

  // 2. Check for an unclosed <chart> tag while streaming
  let isChartPending = false;
  const openMatch = OPEN_CHART_TAG_REGEX.exec(cleaned);
  if (openMatch && openMatch.index !== undefined) {
    isChartPending = true;
    cleaned = cleaned.slice(0, openMatch.index);
  } else {
    // Also hide a partial trailing "<chart" prefix mid-chunk (e.g. "<cha")
    const partialTag = cleaned.match(/<(?:c|ch|cha|char|chart)$/i);
    if (partialTag && partialTag.index !== undefined) {
      isChartPending = true;
      cleaned = cleaned.slice(0, partialTag.index);
    }
  }

  return {
    text: cleaned.trimEnd(),
    chart,
    isChartPending,
    chartError: chart === null && chartError,
  };
}

/**
 * Transforms a validated ChatChart into row-oriented records consumable by Recharts.
 */
export function toRechartsData(
  chart: ChatChart
): Record<string, string | number>[] {
  return chart.x.map((label, idx) => {
    const row: Record<string, string | number> = { label };
    for (const s of chart.series) {
      row[s.name] = s.data[idx];
    }
    return row;
  });
}
