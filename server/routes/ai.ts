import express from "express";
import multer from "multer";
import { chatRequestSchema } from "../../src/lib/schemas.ts";
import {
  LlmNotConfiguredError,
  OcrValidationError,
  runInvoiceOcr,
  streamInventoryChat,
} from "../llm.ts";
import { aiGuard } from "../middleware.ts";
import type { InventoryRepository } from "../repository.ts";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

export function createAiRouter(repo: InventoryRepository): express.Router {
  const router = express.Router();

  // POST /api/ocr
  router.post("/ocr", aiGuard, upload.single("image"), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "請上載送貨單相片" });
        return;
      }

      const mimeType = req.file.mimetype || "image/jpeg";
      if (!mimeType.startsWith("image/")) {
        res.status(400).json({ error: "只支援上載圖片檔案" });
        return;
      }

      const abortController = new AbortController();
      const handleClose = () => {
        if (!res.writableEnded) {
          abortController.abort();
        }
      };
      res.on("close", handleClose);

      try {
        const snapshot = await repo.getSnapshot();
        const reviewPayload = await runInvoiceOcr({
          imageBuffer: req.file.buffer,
          mimeType,
          skus: snapshot.skus,
          signal: abortController.signal,
        });

        if (!res.writableEnded) {
          res.status(200).json(reviewPayload);
        }
      } finally {
        res.off("close", handleClose);
      }
    } catch (error) {
      if (res.writableEnded || (error instanceof Error && error.name === "AbortError")) {
        return;
      }
      if (error instanceof OcrValidationError) {
        res.status(422).json({ error: error.message });
        return;
      }
      if (error instanceof LlmNotConfiguredError) {
        res.status(503).json({ error: "AI 服務未配置" });
        return;
      }
      console.error("[/api/ocr] error:", error);
      res.status(502).json({ error: "送貨單識別失敗，請重試" });
    }
  });

  // POST /api/chat (streaming UTF-8 text; supports <chart> blocks per prompts/chat.md)
  router.post("/chat", aiGuard, async (req, res) => {
    const parsed = chatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "對話內容格式不正確" });
      return;
    }

    try {
      const state = await repo.getSnapshot();

      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no");

      const abortController = new AbortController();
      let clientClosed = false;
      const handleClose = () => {
        if (!res.writableEnded) {
          clientClosed = true;
          abortController.abort();
        }
      };
      res.on("close", handleClose);

      const generator = streamInventoryChat({
        messages: parsed.data.messages,
        state,
        signal: abortController.signal,
      });

      try {
        let wroteAny = false;
        for await (const chunk of generator) {
          if (clientClosed || res.writableEnded) {
            break;
          }
          if (!wroteAny) {
            res.flushHeaders();
          }
          wroteAny = true;
          res.write(chunk);
        }

        if (!clientClosed && !res.writableEnded) {
          if (!wroteAny) {
            res.write("系統入面暫時冇相關資料。");
          }
          res.end();
        }
      } finally {
        res.off("close", handleClose);
      }
    } catch (error) {
      if (res.writableEnded || (error instanceof Error && error.name === "AbortError")) {
        return;
      }
      if (res.headersSent) {
        res.end();
        return;
      }
      if (error instanceof LlmNotConfiguredError) {
        res.status(503).json({ error: "AI 服務未配置" });
        return;
      }
      console.error("[/api/chat] error:", error);
      res.status(502).json({ error: "AI 助手暫時未能回應" });
    }
  });

  return router;
}
