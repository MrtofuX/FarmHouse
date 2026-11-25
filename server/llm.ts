import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  InventoryState,
  OcrReviewPayload,
  Sku,
} from "../src/lib/schemas.js";
import { getServerConfig, isLlmConfigured } from "./config.js";
import { renderChatSystemPrompt } from "./context-builder.js";
import { mapOcrRawToReview } from "./ocr-mapper.js";
import { todayIsoHK } from "./repository.js";

export class LlmNotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmNotConfiguredError";
  }
}

export class OcrValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OcrValidationError";
  }
}

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

function readPromptFile(relativePath: string): string {
  const candidates = [
    path.resolve(process.cwd(), relativePath),
    path.resolve(MODULE_DIR, "..", relativePath),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, "utf-8");
    }
  }
  throw new Error(`Prompt file not found: ${relativePath}`);
}

function getArkCredentials(): { apiKey: string; model: string; baseUrl: string } {
  if (!isLlmConfigured()) {
    throw new LlmNotConfiguredError(
      "Server ARK_API_KEY or ARK_MODEL is not configured."
    );
  }
  const { arkApiKey, arkModel, arkBaseUrl } = getServerConfig();
  return { apiKey: arkApiKey, model: arkModel, baseUrl: arkBaseUrl };
}

/**
 * Defensively extracts the outermost JSON object from LLM text output.
 * Handles plain JSON, Markdown ```json fences, and prose-wrapped JSON while
 * respecting escaped quotes inside string literals.
 */
export function extractJsonObject(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Strip optional Markdown code fence if it wraps the response
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  const startIdx = candidate.indexOf("{");
  if (startIdx === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < candidate.length; i += 1) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return candidate.slice(startIdx, i + 1);
      }
    }
  }

  return null;
}

interface ArkTextPart {
  type?: string;
  text?: string;
}

interface ArkChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | ArkTextPart[] | null;
    };
  }>;
}

function extractMessageContent(data: ArkChatCompletionResponse): string {
  const content = data.choices?.[0]?.message?.content;
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === "string" ? part.text : ""))
      .join("");
  }
  return "";
}

interface ArkStreamChunk {
  choices?: Array<{
    delta?: {
      content?: string | null;
      reasoning_content?: string | null;
    };
  }>;
}

/**
 * Incrementally parses OpenAI/BytePlus ModelArk SSE streams across arbitrary
 * network chunk boundaries. Yields only `choices[0].delta.content` and ignores
 * `reasoning_content`, SSE comments, empty deltas, and `[DONE]`.
 */
export async function* parseArkSseStream(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  const processLine = (rawLine: string): { done: boolean; text: string | null } => {
    const line = rawLine.trim();
    if (!line || line.startsWith(":")) {
      return { done: false, text: null };
    }
    if (!line.startsWith("data:")) {
      return { done: false, text: null };
    }

    const payload = line.slice(5).trim();
    if (!payload) {
      return { done: false, text: null };
    }
    if (payload === "[DONE]") {
      return { done: true, text: null };
    }

    try {
      const parsed = JSON.parse(payload) as ArkStreamChunk;
      const content = parsed.choices?.[0]?.delta?.content;
      if (typeof content === "string" && content.length > 0) {
        return { done: false, text: content };
      }
    } catch {
      // Ignore malformed SSE event payloads safely
    }
    return { done: false, text: null };
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const event = processLine(line);
        if (event.text) {
          yield event.text;
        }
        if (event.done) {
          return;
        }
      }
    }

    // Flush any remaining decoded bytes / trailing line without newline
    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const line of buffer.split(/\r?\n/)) {
        const event = processLine(line);
        if (event.text) {
          yield event.text;
        }
        if (event.done) {
          return;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

async function postArkCompletion(
  payload: Record<string, unknown>,
  signal?: AbortSignal
): Promise<Response> {
  const { apiKey, baseUrl } = getArkCredentials();
  return fetch(baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal,
  });
}

function isResponseFormatRejection(status: number, bodyText: string): boolean {
  if (status !== 400) return false;
  const lower = bodyText.toLowerCase();
  return lower.includes("response_format") || lower.includes("json_object");
}

/**
 * Runs BytePlus ModelArk Vision OCR using the prompts/ocr.md contract,
 * requests JSON mode with defensive extraction + fallback retry, validates
 * raw output via Zod, and applies server-side unit conversion, SKU matching,
 * math checks, and price spike flagging.
 */
export async function runInvoiceOcr(params: {
  imageBuffer: Buffer;
  mimeType: string;
  skus: Sku[];
  signal?: AbortSignal;
}): Promise<OcrReviewPayload> {
  const { model } = getArkCredentials();
  const systemPrompt = readPromptFile("prompts/ocr.md");
  const safeMime = params.mimeType || "image/jpeg";
  const dataUrl = `data:${safeMime};base64,${params.imageBuffer.toString("base64")}`;

  const basePayload = {
    model,
    temperature: 0.1,
    stream: false,
    messages: [
      {
        role: "system",
        content: systemPrompt,
      },
      {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: { url: dataUrl },
          },
          {
            type: "text",
            text: "請根據系統規則讀取這張相片，並只輸出符合 schema 的 JSON object。",
          },
        ],
      },
    ],
  };

  let res = await postArkCompletion(
    { ...basePayload, response_format: { type: "json_object" } },
    params.signal
  );

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    if (isResponseFormatRejection(res.status, errBody)) {
      res = await postArkCompletion(basePayload, params.signal);
    } else {
      throw new Error(
        `ModelArk OCR request failed (${res.status}): ${errBody.slice(0, 300)}`
      );
    }
  }

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(
      `ModelArk OCR fallback request failed (${res.status}): ${errBody.slice(0, 300)}`
    );
  }

  const data = (await res.json()) as ArkChatCompletionResponse;
  const rawText = extractMessageContent(data).trim();
  if (!rawText) {
    throw new OcrValidationError("AI 未能回傳送貨單識別結果");
  }

  const jsonCandidate = extractJsonObject(rawText);
  if (!jsonCandidate) {
    throw new OcrValidationError("AI 回傳格式並非有效 JSON");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(jsonCandidate);
  } catch {
    throw new OcrValidationError("AI 回傳格式並非有效 JSON");
  }

  const mapped = mapOcrRawToReview(parsedJson, params.skus);
  if (!mapped.ok) {
    throw new OcrValidationError(`OCR schema validation failed: ${mapped.error}`);
  }

  return mapped.data;
}

/**
 * Streams inventory Q&A responses via BytePlus ModelArk Chat Completions API,
 * injecting Hong Kong today's date ({{TODAY}}) and authoritative server state ({{CONTEXT}}).
 */
export async function* streamInventoryChat(params: {
  messages: { role: "user" | "assistant"; content: string }[];
  state: InventoryState;
  signal?: AbortSignal;
}): AsyncGenerator<string> {
  const { model } = getArkCredentials();
  const template = readPromptFile("prompts/chat.md");
  const systemInstruction = renderChatSystemPrompt(
    template,
    todayIsoHK(),
    params.state
  );

  const res = await postArkCompletion(
    {
      model,
      stream: true,
      messages: [
        { role: "system", content: systemInstruction },
        ...params.messages.map((msg) => ({
          role: msg.role,
          content: msg.content,
        })),
      ],
    },
    params.signal
  );

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(
      `ModelArk chat request failed (${res.status}): ${errBody.slice(0, 300)}`
    );
  }

  if (!res.body) {
    throw new Error("ModelArk chat response returned an empty stream body");
  }

  yield* parseArkSseStream(res.body);
}
