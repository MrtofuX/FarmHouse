import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type {
  InventoryState,
  OcrReviewPayload,
  Sku,
} from "../src/lib/schemas";
import { getServerConfig, isLlmConfigured } from "./config";
import { renderChatSystemPrompt } from "./context-builder";
import { mapOcrRawToReview } from "./ocr-mapper";
import { todayIsoHK } from "./repository";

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

function createGeminiClient(): GoogleGenAI {
  if (!isLlmConfigured()) {
    throw new LlmNotConfiguredError("Server GEMINI_API_KEY is not configured.");
  }

  return new GoogleGenAI({
    apiKey: getServerConfig().geminiApiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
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

const OCR_GEMINI_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    is_invoice: {
      type: Type.BOOLEAN,
      description: "相片是否為送貨單或發票",
    },
    supplier: {
      type: Type.OBJECT,
      properties: {
        value: { type: Type.STRING, nullable: true },
        confidence: { type: Type.NUMBER },
      },
      required: ["value", "confidence"],
    },
    invoice_no: {
      type: Type.OBJECT,
      properties: {
        value: { type: Type.STRING, nullable: true },
        confidence: { type: Type.NUMBER },
      },
      required: ["value", "confidence"],
    },
    date: {
      type: Type.OBJECT,
      properties: {
        value: { type: Type.STRING, nullable: true },
        confidence: { type: Type.NUMBER },
      },
      required: ["value", "confidence"],
    },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          line: { type: Type.INTEGER },
          name_raw: { type: Type.STRING },
          name_normalized: { type: Type.STRING },
          category: { type: Type.STRING },
          spec: { type: Type.STRING, nullable: true },
          qty: { type: Type.NUMBER, nullable: true },
          unit: { type: Type.STRING, nullable: true },
          unit_price: { type: Type.NUMBER, nullable: true },
          subtotal: { type: Type.NUMBER, nullable: true },
          confidence: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.NUMBER },
              qty: { type: Type.NUMBER },
              unit_price: { type: Type.NUMBER },
              subtotal: { type: Type.NUMBER },
            },
            required: ["name", "qty", "unit_price", "subtotal"],
          },
        },
        required: [
          "line",
          "name_raw",
          "name_normalized",
          "category",
          "spec",
          "qty",
          "unit",
          "unit_price",
          "subtotal",
          "confidence",
        ],
      },
    },
    total: {
      type: Type.OBJECT,
      properties: {
        value: { type: Type.NUMBER, nullable: true },
        confidence: { type: Type.NUMBER },
      },
      required: ["value", "confidence"],
    },
    checks: {
      type: Type.OBJECT,
      properties: {
        line_math_ok: { type: Type.BOOLEAN },
        sum_matches_total: { type: Type.BOOLEAN },
      },
      required: ["line_math_ok", "sum_matches_total"],
    },
    warnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: [
    "is_invoice",
    "supplier",
    "invoice_no",
    "date",
    "items",
    "total",
    "checks",
    "warnings",
  ],
};

/**
 * Runs Gemini Vision OCR using the updated prompts/ocr.md contract,
 * validates raw output via Zod, and applies server-side unit conversion,
 * SKU matching, math checks, and price spike flagging.
 */
export async function runInvoiceOcr(params: {
  imageBuffer: Buffer;
  mimeType: string;
  skus: Sku[];
}): Promise<OcrReviewPayload> {
  const ai = createGeminiClient();
  const { llmModelVision } = getServerConfig();
  const systemPrompt = readPromptFile("prompts/ocr.md");

  const response = await ai.models.generateContent({
    model: llmModelVision,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType || "image/jpeg",
            data: params.imageBuffer.toString("base64"),
          },
        },
        {
          text: "請根據系統規則讀取這張相片，並只輸出符合 schema 的 JSON object。",
        },
      ],
    },
    config: {
      systemInstruction: systemPrompt,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: OCR_GEMINI_RESPONSE_SCHEMA,
    },
  });

  const rawText = (response.text ?? "").trim();
  if (!rawText) {
    throw new OcrValidationError("AI 未能回傳送貨單識別結果");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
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
 * Streams inventory Q&A responses using the updated prompts/chat.md template,
 * injecting Hong Kong today's date ({{TODAY}}) and authoritative server state ({{CONTEXT}}).
 */
export async function* streamInventoryChat(params: {
  messages: { role: "user" | "assistant"; content: string }[];
  state: InventoryState;
}): AsyncGenerator<string> {
  const ai = createGeminiClient();
  const { llmModelChat } = getServerConfig();
  const template = readPromptFile("prompts/chat.md");
  const systemInstruction = renderChatSystemPrompt(
    template,
    todayIsoHK(),
    params.state
  );

  const contents = params.messages.map((msg) => ({
    role: msg.role === "assistant" ? "model" : "user",
    parts: [{ text: msg.content }],
  }));

  const stream = await ai.models.generateContentStream({
    model: llmModelChat,
    contents,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  for await (const chunk of stream) {
    const text = chunk.text;
    if (text) {
      yield text;
    }
  }
}
