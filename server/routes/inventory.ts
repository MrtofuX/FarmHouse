import express from "express";
import {
  createIntakeRequestSchema,
  createSkuRequestSchema,
  finishSoakRequestSchema,
  startSoakRequestSchema,
  submitStockCountRequestSchema,
} from "../../src/lib/schemas.js";
import { isLlmConfigured } from "../config.js";
import {
  requireAuth,
  requireRole,
  verifyCsrfRequest,
} from "../middleware.js";
import type { InventoryRepository } from "../repository.js";

function formatZodError(issues: { message: string }[]): string {
  return issues[0]?.message || "輸入資料格式不正確";
}

export function createInventoryRouter(repo: InventoryRepository): express.Router {
  const router = express.Router();

  // GET /api/health
  router.get("/health", async (_req, res, next) => {
    try {
      const version = await repo.getVersion();
      res.status(200).json({
        ok: true,
        storage: "memory-seed",
        version,
        llmConfigured: isLlmConfigured(),
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/inventory?sinceVersion=N
  router.get("/inventory", requireAuth, async (req, res, next) => {
    try {
      const sinceRaw = req.query.sinceVersion;
      if (typeof sinceRaw === "string" && sinceRaw.trim() !== "") {
        const sinceVersion = Number(sinceRaw);
        const currentVersion = await repo.getVersion();
        if (Number.isInteger(sinceVersion) && sinceVersion === currentVersion) {
          res.status(200).json({ unchanged: true, version: currentVersion });
          return;
        }
      }

      const snapshot = await repo.getSnapshot();
      res.status(200).json(snapshot);
    } catch (err) {
      next(err);
    }
  });

  // POST /api/skus
  router.post("/skus", requireAuth, verifyCsrfRequest, async (req, res, next) => {
    const parsed = createSkuRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error.issues) });
      return;
    }

    try {
      const result = await repo.createSku(parsed.data);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /api/intakes
  router.post("/intakes", requireAuth, verifyCsrfRequest, async (req, res, next) => {
    const parsed = createIntakeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error.issues) });
      return;
    }

    try {
      const { intake, state } = await repo.addIntake(parsed.data);
      res.status(201).json({
        intake,
        skus: state.skus,
        counts: state.counts,
        version: state.version,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/soaks
  router.post("/soaks", requireAuth, verifyCsrfRequest, async (req, res, next) => {
    const parsed = startSoakRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error.issues) });
      return;
    }

    try {
      const result = await repo.startSoak(parsed.data.skuId, parsed.data.dryWeight);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // PATCH /api/soaks/:id
  router.patch(
    "/soaks/:id",
    requireAuth,
    verifyCsrfRequest,
    async (req, res, next) => {
    const batchId = String(req.params.id ?? "").trim();
    if (!batchId) {
      res.status(400).json({ error: "缺少浸發批次編號" });
      return;
    }

    const parsed = finishSoakRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error.issues) });
      return;
    }

    try {
      const result = await repo.finishSoak(batchId, parsed.data.wetWeight);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /api/counts
  router.post("/counts", requireAuth, verifyCsrfRequest, async (req, res, next) => {
    const parsed = submitStockCountRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error.issues) });
      return;
    }

    try {
      const result = await repo.submitStockCount(parsed.data.items, parsed.data.date);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /api/demo/reset (manager role only)
  router.post(
    "/demo/reset",
    requireAuth,
    verifyCsrfRequest,
    requireRole("manager"),
    async (_req, res, next) => {
    try {
      const snapshot = await repo.resetDemoData();
      res.status(200).json(snapshot);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
