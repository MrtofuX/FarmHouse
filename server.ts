import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { getServerConfig } from "./server/config.ts";
import { apiErrorHandler } from "./server/middleware.ts";
import { inventoryRepository } from "./server/repository.ts";
import { createAiRouter } from "./server/routes/ai.ts";
import { createInventoryRouter } from "./server/routes/inventory.ts";

async function startServer() {
  const { port } = getServerConfig();
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  // Mount domain & AI API routers
  app.use("/api", createInventoryRouter(inventoryRepository));
  app.use("/api", createAiRouter(inventoryRepository));

  // Unknown /api/* routes return JSON 404 instead of SPA index.html
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "找不到 API 路徑" });
  });

  // Unified API error handler (400 JSON/validation, 404 not found, 413 upload size, 500 fallback)
  app.use(apiErrorHandler);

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

  app.listen(port, "0.0.0.0", () => {
    console.log(`Farm House Inventory Server listening on http://localhost:${port}`);
  });
}

startServer();
