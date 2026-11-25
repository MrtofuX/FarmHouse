export interface ServerConfig {
  port: number;
  geminiApiKey: string;
  demoPasscode: string;
  rateLimitPerSession: number;
  rateWindowMs: number;
  llmModelVision: string;
  llmModelChat: string;
}

const DEFAULT_MODEL = "gemini-4-hydrogen";
const ONE_HOUR_MS = 60 * 60 * 1000;

export function getServerConfig(): ServerConfig {
  const port = Number(process.env.PORT || 3000);
  const rawLimit = Number(process.env.RATE_LIMIT_PER_SESSION || 30);

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    geminiApiKey: (process.env.GEMINI_API_KEY ?? "").trim(),
    demoPasscode: (process.env.DEMO_PASSCODE ?? "").trim(),
    rateLimitPerSession: Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : 30,
    rateWindowMs: ONE_HOUR_MS,
    llmModelVision: (process.env.LLM_MODEL_VISION ?? "").trim() || DEFAULT_MODEL,
    llmModelChat: (process.env.LLM_MODEL_CHAT ?? "").trim() || DEFAULT_MODEL,
  };
}

export function isLlmConfigured(): boolean {
  const key = getServerConfig().geminiApiKey;
  return Boolean(key) && key !== "MY_GEMINI_API_KEY";
}
