import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import multer from "multer";
import { chatRequestSchema } from "./src/lib/schemas.ts";
import {
  LlmNotConfiguredError,
  OcrValidationError,
  runInvoiceOcr,
  streamInventoryChat,
} from "./server/llm.ts";

const PORT = Number(process.env.PORT || 3000);
const RATE_LIMIT_MAX = Math.max(1, Number(process.env.RATE_LIMIT_PER_SESSION || 30));
const RATE_WINDOW_MS = 60 * 60 * 1000; // 1 hour

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(sessionKey: string): boolean {
  const now = Date.now();
  const existing = rateBuckets.get(sessionKey);
  if (!existing || now > existing.resetAt) {
    rateBuckets.set(sessionKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (existing.count >= RATE_LIMIT_MAX) {
    return false;
  }
  existing.count += 1;
  return true;
}

function verifyDemoPasscode(req: express.Request): boolean {
  const requiredPasscode = process.env.DEMO_PASSCODE?.trim();
  if (!requiredPasscode) return true;
  const provided = String(req.header("x-demo-passcode") ?? "").trim();
  return provided === requiredPasscode;
}

function getSessionKey(req: express.Request): string {
  const headerId = req.header("x-session-id")?.trim();
  if (headerId) return headerId;
  return req.ip || "anonymous";
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  // Guard middleware for AI endpoints
  const aiGuard: express.RequestHandler = (req, res, next) => {
    if (!verifyDemoPasscode(req)) {
      res.status(401).json({ error: "Demo 密碼不正確" });
      return;
    }
    if (!checkRateLimit(getSessionKey(req))) {
      res.status(429).json({ error: "超出本時段請求上限，請稍後再試" });
      return;
    }
    next();
  };

  // POST /api/ocr
  app.post("/api/ocr", aiGuard, upload.single("image"), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "請上載送貨單相片" });
        return;
      }

      let skuCatalog: { id: string; name: string; category?: string; unit?: string }[] = [];
      if (typeof req.body?.skus === "string") {
        try {
          const parsed = JSON.parse(req.body.skus);
          if (Array.isArray(parsed)) skuCatalog = parsed;
        } catch {
          // Ignore malformed catalog list; model will fall back to null skuId
        }
      }

      const result = await runInvoiceOcr({
        imageBuffer: req.file.buffer,
        mimeType: req.file.mimetype || "image/jpeg",
        skuCatalog,
      });

      res.status(200).json(result);
    } catch (error) {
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

  // POST /api/chat (streaming plain text)
  app.post("/api/chat", aiGuard, async (req, res) => {
    const parsed = chatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "對話內容格式不正確" });
      return;
    }

    try {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no");

      const generator = streamInventoryChat(parsed.data);
      let wroteAny = false;
      for await (const chunk of generator) {
        if (!wroteAny) {
          res.flushHeaders();
        }
        wroteAny = true;
        res.write(chunk);
      }

      if (!wroteAny) {
        res.write("示範數據入面暫時冇相關資料。");
      }
      res.end();
    } catch (error) {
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

  // Multer size error handler
  app.use(
    (
      err: Error & { code?: string },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err?.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({ error: "相片檔案超過 2MB 上限" });
        return;
      }
      next(err);
    }
  );

  // Dev Vite middleware vs Production static bundle
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build output not found. Run npm run build first.");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Farm House Inventory Server listening on http://localhost:${PORT}`);
  });
}

startServer();
