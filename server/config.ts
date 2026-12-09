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

function parseCliPort(argv: string[]): number | null {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--port" || arg === "-p") {
      const next = Number(argv[i + 1]);
      if (Number.isInteger(next) && next > 0 && next <= 65535) {
        return next;
      }
    } else if (arg.startsWith("--port=")) {
      const next = Number(arg.slice("--port=".length));
      if (Number.isInteger(next) && next > 0 && next <= 65535) {
        return next;
      }
    }
  }
  return null;
}

export function resolvePort(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env
): number {
  const cliPort = parseCliPort(argv);
  if (cliPort !== null) {
    return cliPort;
  }

  const envPort = Number(env.PORT);
  const isProd = env.NODE_ENV === "production";
  if (Number.isInteger(envPort) && envPort > 0 && envPort <= 65535) {
    // In dev containers, nginx occupies PORT=8080 and proxies to the dev server on 3000.
    if (!isProd && envPort === 8080) {
      return 3000;
    }
    return envPort;
  }

  return 3000;
}

export function getServerConfig(): ServerConfig {
  const port = resolvePort();
  const rawLimit = Number(process.env.RATE_LIMIT_PER_SESSION || 30);
  const envAuthSecret = (process.env.AUTH_SECRET ?? "").trim();

  return {
    port,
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
