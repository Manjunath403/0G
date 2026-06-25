/**
 * zerog-provider.ts  — AI provider with 0G Compute Router in the chain.
 *
 * Provider priority order (auto mode):
 *   1. Gemini 2.5 Flash      — primary, highest quality
 *   2. 0G Compute Router     — decentralized GPU fallback (testnet / mainnet)
 *   3. Gemma via Ollama      — local-only fallback
 *   4. Mock                  — deterministic demo data, always safe
 *
 * This file is a drop-in replacement for provider.ts. All other files import
 * from this path instead of the original provider.ts.
 *
 * IMPORTANT: provider.ts is left untouched as per project convention.
 */

import {
  generateJson as geminiGenerateJson,
  getGeminiConfig,
  getGeminiHealth,
  hasGemini,
} from "./gemini";
import {
  generateJson as gemmaGenerateJson,
  getGemmaConfig,
  hasGemma,
} from "./gemma";
import {
  generateJson as zerogGenerateJson,
  getZeroGComputeConfig,
  getZeroGComputeHealth,
  hasZeroGCompute,
} from "./zerog-compute";

// ─── Shared types (kept identical to provider.ts) ──────────────────────────

export type AiProviderName = "gemini" | "ollama" | "zerog_compute" | "mock";

export type AiProviderMetadata = {
  _mock?: boolean;
  _provider?: AiProviderName;
  _model?: string;
  _error?: string;
  _elapsed_ms?: number;
};

type ProviderPreference = "auto" | "gemini" | "zerog" | "gemma" | "mock";

// ─── Config helpers ─────────────────────────────────────────────────────────

export function getAiProviderPreference(): ProviderPreference {
  const value = (process.env.AI_PROVIDER || "auto").toLowerCase();
  if (
    value === "gemini" ||
    value === "zerog" ||
    value === "gemma" ||
    value === "mock"
  )
    return value;
  return "auto";
}

export function hasConfiguredGemmaFallback(): boolean {
  return Boolean(process.env.OLLAMA_URL || process.env.OLLAMA_MODEL);
}

export function getAiRuntimeConfig() {
  const preference = getAiProviderPreference();
  const gemini = getGeminiConfig();
  const gemma = getGemmaConfig();
  const zerog = getZeroGComputeConfig();

  let preferredProvider: AiProviderName;
  if (preference === "gemini") {
    preferredProvider = "gemini";
  } else if (preference === "zerog") {
    preferredProvider = "zerog_compute";
  } else if (preference === "gemma") {
    preferredProvider = "ollama";
  } else if (preference === "mock") {
    preferredProvider = "mock";
  } else {
    // auto: Gemini → 0G → Gemma → mock
    if (gemini.configured) preferredProvider = "gemini";
    else if (zerog.configured) preferredProvider = "zerog_compute";
    else if (hasConfiguredGemmaFallback()) preferredProvider = "ollama";
    else preferredProvider = "mock";
  }

  const model =
    preferredProvider === "gemini"
      ? gemini.model
      : preferredProvider === "zerog_compute"
        ? zerog.model
        : preferredProvider === "ollama"
          ? gemma.model
          : undefined;

  return {
    preference,
    provider: preferredProvider,
    model,
    gemini,
    zerog,
    gemma,
    gemma_fallback_configured: hasConfiguredGemmaFallback(),
    zerog_configured: zerog.configured,
    local_mode: preferredProvider === "ollama",
  };
}

export function getAiHealth() {
  const runtime = getAiRuntimeConfig();
  return {
    provider: runtime.provider,
    model: runtime.model,
    preference: runtime.preference,
    gemini: getGeminiHealth(),
    zerog_compute: getZeroGComputeHealth(),
    gemma_fallback_configured: runtime.gemma_fallback_configured,
  };
}

// ─── Core generateJson with 0G in the chain ─────────────────────────────────

export async function generateJson<T>(
  prompt: string,
  fallback: T
): Promise<T & AiProviderMetadata> {
  const preference = getAiProviderPreference();

  // Explicit overrides
  if (preference === "mock") return withMockMeta(fallback, "AI_PROVIDER=mock.");
  if (preference === "gemini") {
    if (hasGemini())
      return geminiGenerateJson(prompt, fallback) as Promise<T & AiProviderMetadata>;
    return withMockMeta(fallback, "AI_PROVIDER=gemini but GEMINI_API_KEY is missing.");
  }
  if (preference === "zerog") {
    if (hasZeroGCompute())
      return zerogGenerateJson(prompt, fallback) as Promise<T & AiProviderMetadata>;
    return withMockMeta(fallback, "AI_PROVIDER=zerog but ZEROG_API_KEY is missing.");
  }
  if (preference === "gemma") {
    if (hasGemma())
      return gemmaGenerateJson(prompt, fallback) as Promise<T & AiProviderMetadata>;
    return withMockMeta(fallback, "AI_PROVIDER=gemma but Ollama is not configured.");
  }

  // Auto mode: cascade Gemini → 0G Compute → Gemma → mock

  if (hasGemini()) {
    const result = (await geminiGenerateJson(prompt, fallback)) as T & AiProviderMetadata;
    if (!result._mock) return result;
    // Gemini failed — fall through to 0G
    console.warn("[AI] Gemini failed, falling through to 0G Compute Router.");
  }

  if (hasZeroGCompute()) {
    const result = (await zerogGenerateJson(prompt, fallback)) as T & AiProviderMetadata;
    if (!result._mock) return result;
    // 0G failed — fall through to Gemma
    console.warn("[AI] 0G Compute failed, falling through to Gemma/Ollama.");
  }

  if (hasConfiguredGemmaFallback() && hasGemma()) {
    return gemmaGenerateJson(prompt, fallback) as Promise<T & AiProviderMetadata>;
  }

  return withMockMeta(
    fallback,
    "No AI provider is available (no Gemini key, no 0G key, no Ollama)."
  );
}

// Re-export the unavailable local response helper (unchanged from provider.ts)
export async function generateUnavailableLocalResponse<T>(
  fallback: T,
  message = "This feature is not enabled for this demo."
): Promise<T & AiProviderMetadata> {
  return withMockMeta(fallback, message);
}

// ─── Internal ────────────────────────────────────────────────────────────────

function withMockMeta<T>(fallback: T, message: string): T & AiProviderMetadata {
  if (fallback && typeof fallback === "object" && !Array.isArray(fallback)) {
    return {
      ...(fallback as object),
      _mock: true,
      _provider: "mock",
      _error: message,
    } as T & AiProviderMetadata;
  }
  return {
    value: fallback,
    _mock: true,
    _provider: "mock",
    _error: message,
  } as unknown as T & AiProviderMetadata;
}
