/**
 * 0G Compute Router — decentralized GPU inference client.
 *
 * The Router exposes an OpenAI-compatible /v1/chat/completions endpoint backed
 * by on-chain GPU providers. No external SDK required: just fetch + a Bearer
 * API key obtained from pc.testnet.0g.ai (testnet) or pc.0g.ai (mainnet).
 *
 * Docs: https://docs.0g.ai/developer-hub/building-on-0g/compute-network/router/overview
 */

export type ZeroGComputeProviderMetadata = {
  _mock?: boolean;
  _provider?: "zerog_compute" | "mock";
  _model?: string;
  _error?: string;
  _elapsed_ms?: number;
};

// ─── Config ────────────────────────────────────────────────────────────────

const ZEROG_ROUTER_URL =
  process.env.ZEROG_ROUTER_URL ||
  "https://router-api-testnet.integratenetwork.work/v1";

const ZEROG_API_KEY = process.env.ZEROG_API_KEY || "";

// qwen2.5-omni is currently the text-capable model on the 0G testnet Router.
// Override with ZEROG_MODEL env var if mainnet models become available.
const ZEROG_MODEL =
  process.env.ZEROG_MODEL || "qwen2.5-omni";

const ZEROG_TIMEOUT_MS = Number(process.env.ZEROG_TIMEOUT_MS || 45000);

// ─── Public helpers ─────────────────────────────────────────────────────────

export function hasZeroGCompute(): boolean {
  return Boolean(ZEROG_API_KEY);
}

export function getZeroGComputeConfig() {
  return {
    configured: hasZeroGCompute(),
    base_url: ZEROG_ROUTER_URL,
    model: ZEROG_MODEL,
    timeout_ms: ZEROG_TIMEOUT_MS,
  };
}

export function getZeroGComputeHealth() {
  return {
    provider: "zerog_compute" as const,
    configured: hasZeroGCompute(),
    reachable: hasZeroGCompute(),
    base_url: ZEROG_ROUTER_URL,
    model: ZEROG_MODEL,
  };
}

// ─── Core inference call ─────────────────────────────────────────────────────

/**
 * Call the 0G Compute Router for JSON generation.
 *
 * Mirrors the signature of `generateJson` in gemini.ts so zerog-provider.ts
 * can swap it in transparently.
 */
export async function generateJson<T>(
  prompt: string,
  fallback: T
): Promise<T & ZeroGComputeProviderMetadata> {
  const started = Date.now();

  if (!hasZeroGCompute()) {
    return withMeta(fallback, {
      _mock: true,
      _provider: "mock",
      _model: ZEROG_MODEL,
      _error:
        "0G Compute Router is not configured. Set ZEROG_API_KEY in your .env.local.",
      _elapsed_ms: 0,
    });
  }

  try {
    const response = await withTimeout(
      fetch(`${ZEROG_ROUTER_URL}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ZEROG_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: ZEROG_MODEL,
          messages: [
            {
              role: "system",
              content:
                "You are a helpful assistant. Return only valid JSON without any markdown wrapping.",
            },
            {
              role: "user",
              content: `${prompt}\n\nIMPORTANT: Return only valid JSON. Do not wrap in markdown code blocks.`,
            },
          ],
          temperature: 0.2,
          max_tokens: 1400,
          // Request JSON output when the Router model supports it
          response_format: { type: "json_object" },
        }),
      }),
      ZEROG_TIMEOUT_MS
    );

    if (!response.ok) {
      const errText = await response.text().catch(() => response.statusText);
      throw new Error(
        `0G Router HTTP ${response.status}: ${errText.slice(0, 200)}`
      );
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };

    const content = data.choices?.[0]?.message?.content;
    if (!content?.trim()) {
      throw new Error("0G Router returned an empty response.");
    }

    const parsed = JSON.parse(extractJson(content)) as T;
    return withMeta(parsed, {
      _provider: "zerog_compute",
      _model: ZEROG_MODEL,
      _elapsed_ms: Date.now() - started,
    });
  } catch (error) {
    console.error("[ZeroG Compute] generateJson failed:", error);
    return withMeta(fallback, {
      _mock: true,
      _provider: "zerog_compute",
      _model: ZEROG_MODEL,
      _error: errorMsg(error),
      _elapsed_ms: Date.now() - started,
    });
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────────

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`0G Router timed out after ${ms}ms`)),
          ms
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function extractJson(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return trimmed;
  const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return match?.[1]?.trim() || trimmed;
}

function withMeta<T>(
  value: T,
  meta: ZeroGComputeProviderMetadata
): T & ZeroGComputeProviderMetadata {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { ...(value as object), ...meta } as T & ZeroGComputeProviderMetadata;
  }
  return { value, ...meta } as unknown as T & ZeroGComputeProviderMetadata;
}

function errorMsg(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
