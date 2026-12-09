import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { createApiApp } from "./server/app.ts";
import { getServerConfig } from "./server/config.ts";

async function startServer() {
  const { port } = getServerConfig();
  const app = createApiApp();
  let closeVite: (() => Promise<void>) | null = null;

  // Dev Vite middleware vs Production static bundle
  if (process.env.NODE_ENV !== "production") {
    const disableHmr = process.env.DISABLE_HMR === "true";
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr ? { hmr: false, ws: false } : {}),
      },
      appType: "spa",
    });
    closeVite = () => vite.close();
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

  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`Farm House Inventory Server listening on http://localhost:${port}`);
  });

  const shutdown = () => {
    server.close(() => {
      void (closeVite ? closeVite() : Promise.resolve()).finally(() => {
        process.exit(0);
      });
    });
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

startServer().catch((err) => {
  console.error("Failed to start Farm House Inventory Server:", err);
  process.exit(1);
});
