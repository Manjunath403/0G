import type { AlertSeverity, WatchTalkResponse } from "./types";

export type WatchTalkDiagnostics = {
  route: string;
  input: "transcript" | "audio";
  local_mode: boolean;
  code?: string;
  audio_bytes?: number;
  fallback?: string;
  asr?: unknown;
  [key: string]: unknown;
};

export type WatchTalkRouteResponse = WatchTalkResponse & {
  _mock?: boolean;
  _provider?: string;
  _model?: string;
  _error?: string;
  _elapsed_ms?: number;
  diagnostics?: WatchTalkDiagnostics;
};

const intents = [
  "identity",
  "recognized_person",
  "lumo_identity",
  "patient_identity",
  "person_lookup",
  "memory_recall",
  "recent_memory",
  "confusion",
  "location",
  "location_safety",
  "caregiver_alert",
  "caregiver_action",
  "checkin",
  "medicine",
  "routine",
  "health_summary",
  "carelearn_training",
  "doctor_brief",
  "public_search",
  "ambient_capture_consent",
  "front_camera_identification",
  "capture_stop",
  "safety",
  "stop",
  "general"
] as const satisfies ReadonlyArray<WatchTalkResponse["intent"]>;

const riskLevels = ["low", "medium", "high", "critical"] as const satisfies ReadonlyArray<AlertSeverity>;

const actions = [
  "answer_only",
  "notify_caregiver",
  "ok_checkin",
  "end_session",
  "request_camera_frame",
  "start_capture_session",
  "stop_capture_session"
] as const satisfies ReadonlyArray<WatchTalkResponse["action"]>;

const captureKinds = ["name", "photo", "transcript", "cancel", "complete"] as const;

export function sanitizeWatchTalkResponse(input: unknown, fallback: WatchTalkResponse): WatchTalkRouteResponse {
  const source = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const reply = cleanReply(source.reply, fallback.reply);
  const intent = oneOf(source.intent, intents, fallback.intent);
  const risk_level = oneOf(source.risk_level, riskLevels, fallback.risk_level);
  const action = oneOf(source.action, actions, fallback.action);
  const should_end_session = typeof source.should_end_session === "boolean" ? source.should_end_session : fallback.should_end_session;
  const capture_update = sanitizeCaptureUpdate(source.capture_update);

  return {
    reply,
    intent,
    risk_level,
    action,
    should_end_session,
    ...(capture_update ? { capture_update } : {}),
    ...metadata(source)
  };
}

export function stripRetrievedContext<T extends object>(response: T) {
  const publicResponse = { ...response } as T & { retrieved_context?: unknown };
  delete publicResponse.retrieved_context;
  return publicResponse;
}

function cleanReply(value: unknown, fallback: string) {
  const reply = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return (reply || fallback).slice(0, 360);
}

function oneOf<T extends string>(value: unknown, allowed: ReadonlyArray<T>, fallback: T) {
  return typeof value === "string" && (allowed as ReadonlyArray<string>).includes(value) ? value as T : fallback;
}

function sanitizeCaptureUpdate(value: unknown): WatchTalkResponse["capture_update"] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Record<string, unknown>;
  const kind = oneOf(source.kind, captureKinds, "cancel");
  if (typeof source.accepted !== "boolean") return undefined;
  return {
    kind,
    accepted: source.accepted,
    ...(typeof source.person_name === "string" && source.person_name.trim() ? { person_name: source.person_name.trim().slice(0, 80) } : {}),
    ...(typeof source.person_description === "string" && source.person_description.trim()
      ? { person_description: source.person_description.trim().slice(0, 120) }
      : {})
  };
}

function metadata(source: Record<string, unknown>) {
  return {
    ...(typeof source._mock === "boolean" ? { _mock: source._mock } : {}),
    ...(typeof source._provider === "string" ? { _provider: source._provider } : {}),
    ...(typeof source._model === "string" ? { _model: source._model } : {}),
    ...(typeof source._error === "string" ? { _error: source._error } : {}),
    ...(typeof source._elapsed_ms === "number" ? { _elapsed_ms: source._elapsed_ms } : {})
  };
}
