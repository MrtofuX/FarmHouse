import crypto from "node:crypto";
import type express from "express";
import { getServerConfig } from "./config.js";

export class DomainNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DomainNotFoundError";
  }
}

export class DomainValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DomainValidationError";
  }
}

function sha256Digest(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

/**
 * Constant-time demo passcode check.
 * When DEMO_PASSCODE env var is empty/unset, open demo access is allowed.
 */
export function verifyDemoPasscode(req: express.Request): boolean {
  const required = getServerConfig().demoPasscode;
  if (!required) return true;
  const provided = String(req.header("x-demo-passcode") ?? "").trim();
  if (!provided) return false;
  return crypto.timingSafeEqual(sha256Digest(provided), sha256Digest(required));
}

export const demoPasscodeGuard: express.RequestHandler = (req, res, next) => {
  if (!verifyDemoPasscode(req)) {
    res.status(401).json({ error: "Demo 密碼不正確" });
    return;
  }
  next();
};

const MAX_BUCKETS = 2000;

export function createSessionRateLimiter(): express.RequestHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  const pruneExpired = (now: number) => {
    for (const [key, entry] of buckets) {
      if (now > entry.resetAt) {
        buckets.delete(key);
      }
    }
    // Cap memory usage under arbitrary session headers
    if (buckets.size > MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey !== undefined) {
        buckets.delete(oldestKey);
      }
    }
  };

  return (req, res, next) => {
    const { rateLimitPerSession, rateWindowMs } = getServerConfig();
    const headerId = req.header("x-session-id")?.trim().slice(0, 128);
    const sessionKey = headerId || req.ip || "anonymous";
    const now = Date.now();

    if (buckets.size > 100) {
      pruneExpired(now);
    }

    const existing = buckets.get(sessionKey);
    if (!existing || now > existing.resetAt) {
      buckets.set(sessionKey, { count: 1, resetAt: now + rateWindowMs });
      next();
      return;
    }

    if (existing.count >= rateLimitPerSession) {
      res.status(429).json({ error: "超出本時段請求上限，請稍後再試" });
      return;
    }

    existing.count += 1;
    next();
  };
}

export const sessionRateLimiter = createSessionRateLimiter();

export const aiGuard: express.RequestHandler = (req, res, next) => {
  demoPasscodeGuard(req, res, () => {
    sessionRateLimiter(req, res, next);
  });
};

export const apiErrorHandler: express.ErrorRequestHandler = (
  err: Error & { code?: string; status?: number; type?: string },
  _req,
  res,
  next
) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err?.code === "LIMIT_FILE_SIZE") {
    res.status(413).json({ error: "相片檔案超過 2MB 上限" });
    return;
  }

  if (err?.type === "entity.parse.failed" || err instanceof SyntaxError) {
    res.status(400).json({ error: "JSON 格式不正確" });
    return;
  }

  if (err instanceof DomainNotFoundError) {
    res.status(404).json({ error: err.message });
    return;
  }

  if (err instanceof DomainValidationError) {
    res.status(400).json({ error: err.message });
    return;
  }

  console.error("[api] unexpected error:", err);
  res.status(500).json({ error: "伺服器內部錯誤，請稍後再試" });
};
