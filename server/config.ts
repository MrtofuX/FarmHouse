import crypto from "node:crypto";

export interface ServerConfig {
  port: number;
  arkApiKey: string;
  arkModel: string;
  arkBaseUrl: string;
  demoUsername: string;
  demoPassword: string;
  staffAccountsRaw: string;
  authSecret: string;
  sessionMaxAgeSeconds: number;
  rateLimitPerSession: number;
  rateWindowMs: number;
}

export const DEFAULT_ARK_BASE_URL =
  "https://ark.ap-southeast.bytepluses.com/api/v3/chat/completions";

export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 days

const ONE_HOUR_MS = 60 * 60 * 1000;

// Ephemeral per-process fallback signing key when AUTH_SECRET is not set in env
const EPHEMERAL_AUTH_SECRET = crypto.randomBytes(32).toString("hex");

export function getServerConfig(): ServerConfig {
  const port = Number(process.env.PORT || 3000);
  const rawLimit = Number(process.env.RATE_LIMIT_PER_SESSION || 30);
  const envAuthSecret = (process.env.AUTH_SECRET ?? "").trim();

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    arkApiKey: (process.env.ARK_API_KEY ?? "").trim(),
    arkModel: (process.env.ARK_MODEL ?? "").trim(),
    arkBaseUrl: (process.env.ARK_BASE_URL ?? "").trim() || DEFAULT_ARK_BASE_URL,
    demoUsername: (process.env.DEMO_USERNAME ?? "").trim(),
    demoPassword: process.env.DEMO_PASSWORD ?? "",
    staffAccountsRaw: (process.env.STAFF_ACCOUNTS ?? "").trim(),
    authSecret:
      envAuthSecret && envAuthSecret !== "REPLACE_WITH_RANDOM_32_BYTE_HEX"
        ? envAuthSecret
        : EPHEMERAL_AUTH_SECRET,
    sessionMaxAgeSeconds: SESSION_MAX_AGE_SECONDS,
    rateLimitPerSession:
      Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : 30,
    rateWindowMs: ONE_HOUR_MS,
  };
}

export function isLlmConfigured(): boolean {
  const { arkApiKey, arkModel } = getServerConfig();
  return (
    Boolean(arkApiKey) &&
    arkApiKey !== "MY_ARK_API_KEY" &&
    Boolean(arkModel) &&
    arkModel !== "MY_ARK_MODEL"
  );
}
