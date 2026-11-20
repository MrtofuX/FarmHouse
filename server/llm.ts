import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { ocrResponseSchema } from "../src/lib/schemas.ts";
import type { OcrResponse } from "../src/lib/schemas.ts";

const DEFAULT_MODEL = "gemini-4-hydrogen";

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
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new LlmNotConfiguredError("Server GEMINI_API_KEY is not configured.");
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function readPromptFile(relativePath: string): string {
  const fullPath = path.resolve(process.cwd(), relativePath);
  return fs.readFileSync(fullPath, "utf-8");
}

export async function runInvoiceOcr(params: {
  imageBuffer: Buffer;
  mimeType: string;
  skuCatalog: { id: string; name: string; category?: string; unit?: string }[];
}): Promise<OcrResponse> {
  const ai = createGeminiClient();
  const model = process.env.LLM_MODEL_VISION?.trim() || DEFAULT_MODEL;
  const systemPrompt = readPromptFile("prompts/ocr.md");

  const catalogText = params.skuCatalog
    .map((sku) => `- id: "${sku.id}", 名稱: "${sku.name}", 單位: "${sku.unit ?? "斤"}"`)
    .join("\n");

  const userPrompt = `請讀取以下送貨單相片，並將每一行對應到最合適的系統品項 id（不確定請填 null）。\n\n現有系統品項清單：\n${catalogText}`;

  const response = await ai.models.generateContent({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType || "image/jpeg",
            data: params.imageBuffer.toString("base64"),
          },
        },
        { text: userPrompt },
      ],
    },
    config: {
      systemInstruction: systemPrompt,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          supplier: { type: Type.STRING, description: "供應商名稱" },
          invoiceNo: { type: Type.STRING, nullable: true, description: "送貨單號或發票編號" },
          date: { type: Type.STRING, nullable: true, description: "單據日期 YYYY-MM-DD" },
          lines: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                rawName: { type: Type.STRING, description: "單據上的原本品名" },
                skuId: {
                  type: Type.STRING,
                  nullable: true,
                  description: "最匹配的系統品項 id，不肯定則為 null",
                },
                qty: { type: Type.NUMBER, description: "入貨數量" },
                unit: { type: Type.STRING, description: "單位（如 斤、兩、隻、克）" },
                unitPrice: { type: Type.NUMBER, description: "港幣單價" },
                confidence: { type: Type.NUMBER, description: "識別信心度 0 到 1" },
              },
              required: ["rawName", "skuId", "qty", "unit", "unitPrice", "confidence"],
            },
          },
          total: { type: Type.NUMBER, description: "整張單據合計金額（HKD）" },
        },
        required: ["supplier", "lines", "total"],
      },
    },
  });

  const rawText = (response.text ?? "").trim();
  if (!rawText) {
    throw new OcrValidationError("Model returned empty response.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new OcrValidationError("Model output was not valid JSON.");
  }

  const validated = ocrResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new OcrValidationError(`OCR schema mismatch: ${validated.error.message}`);
  }

  const validSkuIds = new Set(params.skuCatalog.map((s) => s.id));
  const sanitizedLines = validated.data.lines.map((line) => ({
    ...line,
    skuId: line.skuId && validSkuIds.has(line.skuId) ? line.skuId : null,
  }));

  return {
    ...validated.data,
    lines: sanitizedLines,
  };
}

export async function* streamInventoryChat(params: {
  messages: { role: "user" | "assistant"; content: string }[];
  context: {
    skus: unknown[];
    soaks: unknown[];
    counts: unknown[];
    monthlyUsage?: unknown[];
  };
}): AsyncGenerator<string> {
  const ai = createGeminiClient();
  const model = process.env.LLM_MODEL_CHAT?.trim() || DEFAULT_MODEL;
  const basePrompt = readPromptFile("prompts/chat.md");

  const contextBlock = JSON.stringify(
    {
      note: "以下均為農圃飯店示範庫存數據（假設值），單位以 HKD 及各項品項原定單位為準。",
      skus: params.context.skus,
      soaks: params.context.soaks,
      latestCount: params.context.counts[0] ?? null,
      monthlyUsage: params.context.monthlyUsage ?? [],
    },
    null,
    2
  );

  const systemInstruction = `${basePrompt}\n\n=== 當前系統數據（Context） ===\n${contextBlock}`;

  const contents = params.messages.map((msg) => ({
    role: msg.role === "assistant" ? "model" : "user",
    parts: [{ text: msg.content }],
  }));

  const stream = await ai.models.generateContentStream({
    model,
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
