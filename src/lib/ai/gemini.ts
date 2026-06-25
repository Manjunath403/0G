import { GoogleGenAI } from "@google/genai";

export type GeminiProviderMetadata = {
  _mock?: boolean;
  _provider?: "gemini" | "mock";
  _model?: string;
  _error?: string;
  _elapsed_ms?: number;
};

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS || 45000);
const GEMINI_MAX_OUTPUT_TOKENS = Number(process.env.GEMINI_MAX_OUTPUT_TOKENS || 1400);

let client: GoogleGenAI | null = null;

export function hasGemini() {
  return Boolean(process.env.GEMINI_API_KEY);
}

export function getGeminiConfig() {
  return {
    configured: hasGemini(),
    model: GEMINI_MODEL,
    timeout_ms: GEMINI_TIMEOUT_MS,
    max_output_tokens: GEMINI_MAX_OUTPUT_TOKENS
  };
}

export function getGeminiHealth() {
  return {
    provider: "gemini" as const,
    configured: hasGemini(),
    reachable: hasGemini(),
    model: GEMINI_MODEL,
    timeout_ms: GEMINI_TIMEOUT_MS
  };
}

export async function generateJson<T>(prompt: string, fallback: T): Promise<T & GeminiProviderMetadata> {
  const started = Date.now();

  if (!hasGemini()) {
    return withMetadata(fallback, {
      _mock: true,
      _provider: "mock",
      _model: GEMINI_MODEL,
      _error: "Gemini API key is not configured. Set GEMINI_API_KEY.",
      _elapsed_ms: Date.now() - started
    });
  }

  try {
    const response = await withTimeout(
      getClient().models.generateContent({
        model: GEMINI_MODEL,
        contents: `${prompt}\n\nReturn only valid JSON. Do not wrap the JSON in markdown.`,
        config: {
          responseMimeType: "application/json",
          temperature: 0.2,
          maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS
        }
      }),
      GEMINI_TIMEOUT_MS
    );

    const text = response.text || "";
    if (!text.trim()) throw new Error("Gemini returned an empty JSON response");

    const parsed = JSON.parse(extractJson(text)) as T;
    return withMetadata(parsed, {
      _provider: "gemini",
      _model: GEMINI_MODEL,
      _elapsed_ms: Date.now() - started
    });
  } catch (error) {
    console.error("Gemini generateJson failed:", error);
    return withMetadata(fallback, {
      _mock: true,
      _provider: "gemini",
      _model: GEMINI_MODEL,
      _error: errorMessage(error),
      _elapsed_ms: Date.now() - started
    });
  }
}

function getClient() {
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(`Gemini request timed out after ${timeoutMs}ms`)), timeoutMs);
      })
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function extractJson(text: string) {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return trimmed;
  const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return match?.[1]?.trim() || trimmed;
}

function withMetadata<T>(value: T, metadata: GeminiProviderMetadata): T & GeminiProviderMetadata {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { ...(value as object), ...metadata } as T & GeminiProviderMetadata;
  }
  return { value, ...metadata } as unknown as T & GeminiProviderMetadata;
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  return String(error);
}
