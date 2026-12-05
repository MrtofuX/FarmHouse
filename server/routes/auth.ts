import express from "express";
import {
  claimDemoCredentialsSchema,
  loginRequestSchema,
} from "../../src/lib/schemas.js";
import {
  authenticateStaff,
  buildClearSessionCookie,
  buildSessionSetCookie,
  claimFirstRunCredentials,
  isFirstRunSetupNeeded,
  signSessionToken,
} from "../auth.js";
import {
  getAuthenticatedUser,
  loginRateLimiter,
  verifyCsrfRequest,
} from "../middleware.js";

function formatZodError(issues: { message: string }[]): string {
  return issues[0]?.message || "輸入資料格式不正確";
}

export function createAuthRouter(): express.Router {
  const router = express.Router();

  // GET /api/auth/me — check current signed cookie session
  router.get("/me", (req, res) => {
    const user = getAuthenticatedUser(req);
    if (user) {
      res.status(200).json({
        authenticated: true,
        user,
        needsSetup: false,
      });
      return;
    }

    res.status(200).json({
      authenticated: false,
      user: null,
      needsSetup: isFirstRunSetupNeeded(),
    });
  });

  // POST /api/auth/login — verify demo username & password and issue signed HttpOnly cookie
  router.post("/login", verifyCsrfRequest, loginRateLimiter, (req, res) => {
    const parsed = loginRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error.issues) });
      return;
    }

    const user = authenticateStaff(parsed.data.username, parsed.data.password);
    if (!user) {
      res.status(401).json({ error: "用戶名稱或密碼不正確" });
      return;
    }

    const token = signSessionToken(user);
    res.setHeader("Set-Cookie", buildSessionSetCookie(token));
    res.status(200).json({ user });
  });

  // POST /api/auth/setup — one-time preview credential claim when DEMO_USERNAME/DEMO_PASSWORD are unset
  router.post("/setup", verifyCsrfRequest, loginRateLimiter, (req, res) => {
    if (!isFirstRunSetupNeeded()) {
      res.status(403).json({ error: "登入憑證已設定，請直接登入" });
      return;
    }

    const parsed = claimDemoCredentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error.issues) });
      return;
    }

    const user = claimFirstRunCredentials(parsed.data);
    if (!user) {
      res.status(403).json({ error: "登入憑證已設定，請直接登入" });
      return;
    }

    const token = signSessionToken(user);
    res.setHeader("Set-Cookie", buildSessionSetCookie(token));
    res.status(201).json({ user });
  });

  // POST /api/auth/logout — clear signed session cookie
  router.post("/logout", verifyCsrfRequest, (_req, res) => {
    res.setHeader("Set-Cookie", buildClearSessionCookie());
    res.status(200).json({ ok: true });
  });

  return router;
}
