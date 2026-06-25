const ASR_URL = (process.env.ASR_URL || "http://127.0.0.1:9123").replace(/\/$/, "");
const ASR_TIMEOUT_MS = Number(process.env.ASR_TIMEOUT_MS || 90000);

export type LocalAsrHealth = {
  ok: boolean;
  configured: boolean;
  url: string;
  service?: string;
  model?: string;
  loaded?: boolean;
  device?: string;
  compute_type?: string;
  load_ms?: number;
  last_latency_ms?: number;
  response_ms?: number;
  error?: string;
};

export type LocalAsrResult = {
  ok: boolean;
  transcript: string;
  language?: string;
  language_probability?: number;
  duration?: number;
  elapsed_ms?: number;
  audio_bytes?: number;
  model?: string;
  device?: string;
  compute_type?: string;
  segments?: Array<{ start: number; end: number; text: string }>;
  error?: string;
  status?: number;
};

export function getAsrConfig() {
  return {
    url: ASR_URL,
    timeout_ms: ASR_TIMEOUT_MS
  };
}

export async function getLocalAsrHealth(): Promise<LocalAsrHealth> {
  const started = Date.now();
  try {
    const res = await fetchWithTimeout(`${ASR_URL}/health`, { method: "GET" }, Math.min(ASR_TIMEOUT_MS, 30000));
    const data = await safeJson(res);
    return {
      ok: res.ok && data.ok !== false,
      configured: true,
      url: ASR_URL,
      ...data,
      response_ms: Date.now() - started
    };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      url: ASR_URL,
      response_ms: Date.now() - started,
      error: errorMessage(error)
    };
  }
}

export async function transcribeLocalAudio(input: {
  audio: Uint8Array;
  filename?: string;
  mimeType?: string;
}): Promise<LocalAsrResult> {
  const started = Date.now();
  try {
    const form = new FormData();
    const bytes = input.audio.byteLength;
    const arrayBuffer = new ArrayBuffer(bytes);
    new Uint8Array(arrayBuffer).set(input.audio);
    const blob = new Blob([arrayBuffer], { type: input.mimeType || "audio/aac" });
    form.append("audio", blob, input.filename || "watch_audio.aac");

    const res = await fetchWithTimeout(`${ASR_URL}/transcribe`, {
      method: "POST",
      body: form
    }, ASR_TIMEOUT_MS);
    const data = await safeJson(res);
    return {
      ok: res.ok && data.ok !== false && Boolean(cleanTranscript(data.transcript)),
      transcript: cleanTranscript(data.transcript),
      language: typeof data.language === "string" ? data.language : undefined,
      language_probability: numberOrUndefined(data.language_probability),
      duration: numberOrUndefined(data.duration),
      elapsed_ms: numberOrUndefined(data.elapsed_ms) || Date.now() - started,
      audio_bytes: numberOrUndefined(data.audio_bytes) || bytes,
      model: typeof data.model === "string" ? data.model : undefined,
      device: typeof data.device === "string" ? data.device : undefined,
      compute_type: typeof data.compute_type === "string" ? data.compute_type : undefined,
      segments: Array.isArray(data.segments) ? data.segments : undefined,
      error: typeof data.error === "string" ? data.error : res.ok ? undefined : `ASR HTTP ${res.status}`,
      status: res.status
    };
  } catch (error) {
    return {
      ok: false,
      transcript: "",
      elapsed_ms: Date.now() - started,
      error: errorMessage(error)
    };
  }
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function safeJson(res: Response) {
  const text = await res.text().catch(() => "");
  if (!text) return {} as Record<string, unknown>;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { error: text.slice(0, 300) };
  }
}

function cleanTranscript(value: unknown) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function numberOrUndefined(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  return String(error);
}
