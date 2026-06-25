import { NextResponse } from "next/server";
import { getAsrConfig, transcribeLocalAudio, type LocalAsrResult } from "@/lib/asr";
import { getAiRuntimeConfig } from "@/lib/ai/zerog-provider";
import { appendWearEvent } from "@/lib/watch-sync-server";
import { handleWatchTalkTranscript } from "@/lib/watch-talk-server";
import { sanitizeWatchTalkResponse } from "@/lib/watch-talk-response";
import type { WatchTalkResponse } from "@/lib/types";

const MIN_AUDIO_BYTES = 600;

const fallbackReply: WatchTalkResponse = {
  reply: "I could not transcribe that locally. I will open watch voice input so you can say the words again.",
  intent: "general",
  risk_level: "low",
  action: "answer_only",
  should_end_session: false
};

type AudioTalkInput = {
  patientId: string;
  sessionId: string;
  audio: Uint8Array;
  audioBytes: number;
  mimeType: string;
  filename: string;
  streamProgress: boolean;
};

type ProgressWriter = (event: string, data?: Record<string, unknown>) => void;

export async function POST(request: Request) {
  const parsed = await parseAudioRequest(request);

  if (parsed.streamProgress) {
    return streamAudioTalk(parsed);
  }

  const response = await processAudioTalk(parsed);
  return NextResponse.json(response);
}

async function processAudioTalk(input: AudioTalkInput, progress?: ProgressWriter) {
  progress?.("audio_received", {
    audio_bytes: input.audioBytes,
    mime_type: input.mimeType,
    asr_url: getAsrConfig().url
  });

  if (input.audioBytes < MIN_AUDIO_BYTES) {
    await logAudioFailure(input, "local_asr_audio_too_short", `Audio clip too short: ${input.audioBytes} bytes.`);
    return audioFailure(input, "local_asr_audio_too_short", { audio_bytes: input.audioBytes });
  }

  progress?.("transcribing", {
    message: "Transcribing locally",
    asr_url: getAsrConfig().url
  });

  const asr = await transcribeLocalAudio({
    audio: input.audio,
    filename: input.filename,
    mimeType: input.mimeType
  });
  const transcript = asr.transcript.trim();

  if (!asr.ok || !transcript) {
    const code = asr.error === "audio_too_short" ? "local_asr_audio_too_short" : asr.error ? "local_asr_failed" : "local_asr_empty_transcript";
    await logAudioFailure(input, code, `Local ASR failed for session ${input.sessionId}: ${asr.error || "empty transcript"}.`);
    return audioFailure(input, code, { asr: summarizeAsr(asr) });
  }

  progress?.("transcribed", {
    transcript,
    asr: summarizeAsr(asr)
  });
  progress?.("thinking", {
    message: "Thinking with 0G"
  });

  return handleWatchTalkTranscript({
    transcript,
    patientId: input.patientId,
    sessionId: input.sessionId,
    route: "/api/watch/talk-audio",
    inputMode: "audio",
    diagnostics: {
      audio_bytes: input.audioBytes,
      asr: summarizeAsr(asr)
    }
  });
}

function streamAudioTalk(input: AudioTalkInput) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const write: ProgressWriter = (event, data = {}) => {
        controller.enqueue(
          encoder.encode(
            `${JSON.stringify({
              event,
              timestamp: new Date().toISOString(),
              route: "/api/watch/talk-audio",
              ...data
            })}\n`
          )
        );
      };

      try {
        const response = await processAudioTalk(input, write);
        write("final", { response });
      } catch (error) {
        write("final", {
          response: audioFailure(input, "local_asr_unhandled_error", {
            error: error instanceof Error ? error.message : String(error)
          })
        });
      } finally {
        controller.close();
      }
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform"
    }
  });
}

async function parseAudioRequest(request: Request): Promise<AudioTalkInput> {
  const contentType = request.headers.get("content-type") || "";
  const defaultSessionId = `watch_talk_${Date.now()}`;

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const audioPart = form.get("audio");
    const audioFile = isFileLike(audioPart) ? audioPart : null;
    const audio = audioFile ? new Uint8Array(await audioFile.arrayBuffer()) : new Uint8Array();
    const filename = audioFile?.name || "watch_audio.aac";
    return {
      patientId: stringField(form.get("patient_id"), "patient_rajamma"),
      sessionId: stringField(form.get("session_id"), defaultSessionId),
      audio,
      audioBytes: audio.byteLength,
      mimeType: stringField(form.get("mime_type"), audioFile?.type || "audio/aac"),
      filename,
      streamProgress: booleanField(form.get("stream_progress"))
    };
  }

  const body = await request.json().catch(() => ({}));
  const audioBase64 = String(body.audio_base64 || body.audio || "").replace(/^data:[^;]+;base64,/i, "");
  const audio = audioBase64 ? Buffer.from(audioBase64, "base64") : Buffer.alloc(0);

  return {
    patientId: String(body.patient_id || "patient_rajamma"),
    sessionId: String(body.session_id || defaultSessionId),
    audio,
    audioBytes: audio.byteLength || Number(body.audio_bytes || 0),
    mimeType: String(body.mime_type || "audio/aac"),
    filename: String(body.filename || "watch_audio.aac"),
    streamProgress: body.stream_progress === true || body.stream_progress === "true"
  };
}

function audioFailure(input: AudioTalkInput, code: string, extraDiagnostics: Record<string, unknown>) {
  const runtime = getAiRuntimeConfig();
  const provider = runtime.provider;
  const model = runtime.model;
  const response = sanitizeWatchTalkResponse(
    {
      ...fallbackReply,
      _mock: true,
      _provider: provider,
      _model: model,
      _error: code
    },
    fallbackReply
  );

  return {
    ok: false,
    session_id: input.sessionId,
    transcript: "",
    provider,
    model,
    ...response,
    diagnostics: {
      route: "/api/watch/talk-audio",
      input: "audio",
      local_mode: runtime.local_mode,
      ai_preference: runtime.preference,
      code,
      fallback: "android_voice_input",
      audio_bytes: input.audioBytes,
      asr_url: getAsrConfig().url,
      ...extraDiagnostics
    }
  };
}

async function logAudioFailure(input: AudioTalkInput, code: string, message: string) {
  await appendWearEvent({
    id: `wear_audio_asr_${Date.now()}`,
    patient_id: input.patientId,
    type: "talk_turn",
    timestamp: new Date().toISOString(),
    message: `${message} Code: ${code}. Audio bytes: ${input.audioBytes}.`
  }).catch(() => {
    // The route should still return diagnostics if event logging is unavailable.
  });
}

function summarizeAsr(asr: LocalAsrResult) {
  return {
    ok: asr.ok,
    transcript: asr.transcript,
    language: asr.language,
    language_probability: asr.language_probability,
    duration: asr.duration,
    elapsed_ms: asr.elapsed_ms,
    audio_bytes: asr.audio_bytes,
    model: asr.model,
    device: asr.device,
    compute_type: asr.compute_type,
    error: asr.error,
    status: asr.status
  };
}

function isFileLike(value: FormDataEntryValue | null): value is File {
  return Boolean(value && typeof value === "object" && "arrayBuffer" in value && "name" in value);
}

function stringField(value: FormDataEntryValue | null, fallback: string) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function booleanField(value: FormDataEntryValue | null) {
  return value === "true" || value === "1";
}
