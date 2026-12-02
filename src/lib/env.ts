import "server-only";

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";

const DEPRECATED_GEMINI_MODELS = new Set([
  "gemini-2.5-flash",
  "models/gemini-2.5-flash",
  "gemini-2.5-flash-latest",
  "models/gemini-2.5-flash-latest",
]);

function readEnv(name: string): string | undefined {
  const val = process.env[name]?.trim();
  if (!val) return undefined;
  if (val.startsWith("your_") || val.startsWith("replace_with_")) return undefined;
  return val;
}

/**
 * Normalizes Gemini model IDs, automatically upgrading deprecated
 * `gemini-2.5-flash` overrides to `DEFAULT_GEMINI_MODEL` ("gemini-3.8-flash").
 */
export function normalizeGeminiModel(rawModel?: string): string {
  const trimmed = rawModel?.trim();
  if (!trimmed) return DEFAULT_GEMINI_MODEL;
  if (DEPRECATED_GEMINI_MODELS.has(trimmed.toLowerCase())) {
    return DEFAULT_GEMINI_MODEL;
  }
  return trimmed;
}

export function getGeminiConfig() {
  const apiKey = readEnv("GEMINI_API_KEY");
  const model = normalizeGeminiModel(readEnv("GEMINI_MODEL"));
  return { apiKey, model };
}

export function getElevenLabsConfig() {
  const apiKey = readEnv("ELEVENLABS_API_KEY");
  const voiceId = readEnv("ELEVENLABS_VOICE_ID");
  const modelId = readEnv("ELEVENLABS_MODEL_ID") ?? "eleven_flash_v2_5";
  return { apiKey, voiceId, modelId };
}

export function getGoogleOAuthConfig() {
  const clientId = readEnv("GOOGLE_CLIENT_ID");
  const clientSecret = readEnv("GOOGLE_CLIENT_SECRET");
  return { clientId, clientSecret };
}

export function getAuthSecret(): string | undefined {
  return readEnv("AUTH_SECRET");
}

export function getRedisConfig() {
  const url =
    readEnv("UPSTASH_REDIS_REST_URL") ?? readEnv("KV_REST_API_URL");
  const token =
    readEnv("UPSTASH_REDIS_REST_TOKEN") ?? readEnv("KV_REST_API_TOKEN");
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ""), token };
}

export function getEnvDiagnostics() {
  const gemini = getGeminiConfig();
  const eleven = getElevenLabsConfig();
  const google = getGoogleOAuthConfig();
  const authSecret = getAuthSecret();
  const redis = getRedisConfig();

  return {
    geminiConfigured: Boolean(gemini.apiKey),
    geminiModel: gemini.model,
    elevenLabsConfigured: Boolean(eleven.apiKey && eleven.voiceId),
    googleOAuthConfigured: Boolean(google.clientId && google.clientSecret),
    authSecretConfigured: Boolean(authSecret),
    durableCloudMemoryConfigured: Boolean(redis),
    runningOnVercel: process.env.VERCEL === "1",
  };
}
