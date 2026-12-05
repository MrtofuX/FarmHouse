import express from "express";
import { apiErrorHandler } from "./middleware.js";
import { inventoryRepository, type InventoryRepository } from "./repository.js";
import { createAiRouter } from "./routes/ai.js";
import { createAuthRouter } from "./routes/auth.js";
import { createInventoryRouter } from "./routes/inventory.js";

/**
 * Shared Express API app factory used by both:
 * - Local / Cloud Run server (`server.ts`)
 * - Vercel Serverless Function (`api/index.ts`)
 */
export function createApiApp(
  repo: InventoryRepository = inventoryRepository
): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "2mb" }));

  // Prevent CDN or mobile browser caching on live inventory API responses
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  // Mount staff authentication, domain, and AI API routers
  app.use("/api/auth", createAuthRouter());
  app.use("/api", createInventoryRouter(repo));
  app.use("/api", createAiRouter(repo));

  // Unknown /api/* routes return JSON 404 instead of SPA index.html
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "找不到 API 路徑" });
  });

  // Unified API error handler (400 JSON/validation, 404 not found, 413 upload size, 500 fallback)
  app.use(apiErrorHandler);

  return app;
}
