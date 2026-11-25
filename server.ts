import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { createApiApp } from "./server/app.js";
import { getServerConfig } from "./server/config.js";

async function startServer() {
  const { port } = getServerConfig();
  const app = createApiApp();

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
