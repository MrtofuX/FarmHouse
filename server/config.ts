export interface ServerConfig {
  port: number;
  arkApiKey: string;
  arkModel: string;
  arkBaseUrl: string;
  demoPasscode: string;
  rateLimitPerSession: number;
  rateWindowMs: number;
}

export const DEFAULT_ARK_BASE_URL =
  "https://ark.ap-southeast.bytepluses.com/api/v3/chat/completions";

const ONE_HOUR_MS = 60 * 60 * 1000;

export function getServerConfig(): ServerConfig {
  const port = Number(process.env.PORT || 3000);
  const rawLimit = Number(process.env.RATE_LIMIT_PER_SESSION || 30);

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    arkApiKey: (process.env.ARK_API_KEY ?? "").trim(),
    arkModel: (process.env.ARK_MODEL ?? "").trim(),
    arkBaseUrl: (process.env.ARK_BASE_URL ?? "").trim() || DEFAULT_ARK_BASE_URL,
    demoPasscode: (process.env.DEMO_PASSCODE ?? "").trim(),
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
