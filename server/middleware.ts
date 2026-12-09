import type express from "express";
import type { AuthUser, StaffRole } from "../src/lib/schemas.ts";
import {
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "./auth.ts";
import { getServerConfig } from "./config.ts";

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

export function getAuthenticatedUser(req: express.Request): AuthUser | null {
  const cookies = parseCookieHeader(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;
  return verifySessionToken(rawToken);
}

/**
 * Enforces an active, server-verified staff session cookie on protected routes.
 */
export const requireAuth: express.RequestHandler = (req, res, next) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: "請先登入系統" });
    return;
  }
  res.locals.user = user;
  next();
};

/**
 * Enforces role-based authorization on privileged routes (e.g. manager-only reset).
 */
export function requireRole(role: StaffRole): express.RequestHandler {
  return (_req, res, next) => {
    const user = res.locals.user as AuthUser | undefined;
    if (!user) {
      res.status(401).json({ error: "請先登入系統" });
      return;
    }
    if (user.role !== role) {
      res.status(403).json({ error: "只有經理帳戶可執行此操作" });
      return;
    }
    next();
  };
}

/**
 * Verifies Origin host or explicit X-Requested-With custom header on
 * cookie-authenticated state-changing requests (POST/PUT/PATCH/DELETE).
 */
export const verifyCsrfRequest: express.RequestHandler = (req, res, next) => {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    next();
    return;
  }

  const customHeader = (req.header("x-requested-with") ?? "").trim();
  if (customHeader.length > 0) {
    next();
    return;
  }

  const origin = (req.header("origin") ?? "").trim();
  const expectedHost = (
    req.header("x-forwarded-host") ??
    req.header("host") ??
    ""
  )
    .split(",")[0]
    .trim()
    .toLowerCase();

  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost === expectedHost) {
        next();
        return;
      }
    } catch {
      // Invalid Origin URL falls through to 403
    }
  }

  res.status(403).json({ error: "無效的跨站請求" });
};

const MAX_BUCKETS = 2000;

export function createRateLimiter(options: {
  getLimit: () => number;
  getWindowMs: () => number;
  keyFn: (req: express.Request, res: express.Response) => string;
  errorMessage: string;
}): express.RequestHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  const pruneExpired = (now: number) => {
    for (const [key, entry] of buckets) {
      if (now > entry.resetAt) {
        buckets.delete(key);
      }
    }
    if (buckets.size > MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey !== undefined) {
        buckets.delete(oldestKey);
      }
    }
  };

  return (req, res, next) => {
    const limit = options.getLimit();
    const windowMs = options.getWindowMs();
    const key = options.keyFn(req, res);
    const now = Date.now();

    if (buckets.size > 100) {
      pruneExpired(now);
    }

    const existing = buckets.get(key);
    if (!existing || now > existing.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= limit) {
      res.status(429).json({ error: options.errorMessage });
      return;
    }

    existing.count += 1;
    next();
  };
}

export const sessionRateLimiter = createRateLimiter({
  getLimit: () => getServerConfig().rateLimitPerSession,
  getWindowMs: () => getServerConfig().rateWindowMs,
  keyFn: (req, res) => {
    const user = res.locals.user as AuthUser | undefined;
    const headerId = req.header("x-session-id")?.trim().slice(0, 128);
    return user?.username || headerId || req.ip || "anonymous";
  },
  errorMessage: "超出本時段請求上限，請稍後再試",
});

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

export const loginRateLimiter = createRateLimiter({
  getLimit: () => 10,
  getWindowMs: () => FIFTEEN_MINUTES_MS,
  keyFn: (req) => {
    const forwarded = req.header("x-forwarded-for")?.split(",")[0]?.trim();
    return forwarded || req.ip || "login-anonymous";
  },
  errorMessage: "登入嘗試過多，請稍後再試",
});

export const aiGuard: express.RequestHandler = (req, res, next) => {
  requireAuth(req, res, () => {
    verifyCsrfRequest(req, res, () => {
      sessionRateLimiter(req, res, next);
    });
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
