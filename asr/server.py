from __future__ import annotations

import os
import subprocess
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, UploadFile
from fastapi.responses import JSONResponse
from faster_whisper import WhisperModel

try:
    import ctranslate2
except Exception:  # pragma: no cover - optional runtime diagnostic only
    ctranslate2 = None


APP_NAME = "caregrid-local-asr"
MODEL_NAME = os.environ.get("ASR_MODEL", "small")
DEVICE_PREF = os.environ.get("ASR_DEVICE", "auto").lower()
CPU_COMPUTE_TYPE = os.environ.get("ASR_CPU_COMPUTE_TYPE", "int8")
CUDA_COMPUTE_TYPE = os.environ.get("ASR_CUDA_COMPUTE_TYPE", "int8_float16")
MODEL_DIR = os.environ.get("ASR_MODEL_DIR") or None
TMP_DIR = Path(os.environ.get("ASR_TMP_DIR", "tmp/asr")).resolve()
LANGUAGE = os.environ.get("ASR_LANGUAGE", "").strip() or None
VAD_FILTER = os.environ.get("ASR_VAD_FILTER", "true").lower() != "false"
BEAM_SIZE = int(os.environ.get("ASR_BEAM_SIZE", "5"))
TEMPERATURE = float(os.environ.get("ASR_TEMPERATURE", "0"))
MIN_CUDA_FREE_MB = int(os.environ.get("ASR_MIN_CUDA_FREE_MB", "1800"))

TMP_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title=APP_NAME)

_model_lock = threading.Lock()
_model: WhisperModel | None = None
_model_info: dict[str, Any] = {
    "loaded": False,
    "model": MODEL_NAME,
    "device": None,
    "compute_type": None,
    "load_ms": None,
    "load_error": None,
}
_last_latency_ms: int | None = None


@app.get("/health")
def health() -> JSONResponse:
    started = time.monotonic()
    try:
        ensure_model()
        status_code = 200
        ok = True
        error = None
    except Exception as exc:
        status_code = 503
        ok = False
        error = str(exc)

    return JSONResponse(
        status_code=status_code,
        content={
            "ok": ok,
            "service": APP_NAME,
            "model": MODEL_NAME,
            "loaded": _model is not None,
            "device": _model_info.get("device"),
            "compute_type": _model_info.get("compute_type"),
            "load_ms": _model_info.get("load_ms"),
            "last_latency_ms": _last_latency_ms,
            "vad_filter": VAD_FILTER,
            "beam_size": BEAM_SIZE,
            "language": LANGUAGE or "auto",
            "cuda_available": cuda_available(),
            "cuda_free_mb": cuda_free_mb(),
            "response_ms": int((time.monotonic() - started) * 1000),
            "error": error or _model_info.get("load_error"),
        },
    )


@app.post("/transcribe")
async def transcribe(audio: UploadFile = File(...)) -> JSONResponse:
    started = time.monotonic()
    suffix = Path(audio.filename or "watch_audio.aac").suffix or ".aac"
    path = TMP_DIR / f"watch_{uuid.uuid4().hex}{suffix}"
    audio_bytes = 0

    try:
        payload = await audio.read()
        audio_bytes = len(payload)
        if audio_bytes < 600:
            return JSONResponse(
                status_code=422,
                content={
                    "ok": False,
                    "transcript": "",
                    "error": "audio_too_short",
                    "audio_bytes": audio_bytes,
                    "elapsed_ms": int((time.monotonic() - started) * 1000),
                },
            )

        path.write_bytes(payload)
        model = ensure_model()
        segments_iter, info = model.transcribe(
            str(path),
            language=LANGUAGE,
            beam_size=BEAM_SIZE,
            temperature=TEMPERATURE,
            vad_filter=VAD_FILTER,
            condition_on_previous_text=False,
            word_timestamps=False,
        )
        segments = [
            {
                "start": round(float(segment.start), 2),
                "end": round(float(segment.end), 2),
                "text": clean_text(segment.text),
            }
            for segment in segments_iter
        ]
        transcript = clean_text(" ".join(segment["text"] for segment in segments))
        elapsed_ms = int((time.monotonic() - started) * 1000)
        set_last_latency(elapsed_ms)

        return JSONResponse(
            content={
                "ok": bool(transcript),
                "transcript": transcript,
                "language": getattr(info, "language", None),
                "language_probability": round(float(getattr(info, "language_probability", 0.0)), 4),
                "duration": round(float(getattr(info, "duration", 0.0)), 2),
                "elapsed_ms": elapsed_ms,
                "audio_bytes": audio_bytes,
                "model": MODEL_NAME,
                "device": _model_info.get("device"),
                "compute_type": _model_info.get("compute_type"),
                "segments": segments[:8],
                "error": None if transcript else "empty_transcript",
            }
        )
    except Exception as exc:
        elapsed_ms = int((time.monotonic() - started) * 1000)
        set_last_latency(elapsed_ms)
        return JSONResponse(
            status_code=500,
            content={
                "ok": False,
                "transcript": "",
                "error": str(exc),
                "elapsed_ms": elapsed_ms,
                "audio_bytes": audio_bytes,
                "model": MODEL_NAME,
                "device": _model_info.get("device"),
                "compute_type": _model_info.get("compute_type"),
            },
        )
    finally:
        try:
            path.unlink(missing_ok=True)
        except Exception:
            pass


def ensure_model() -> WhisperModel:
    global _model, _model_info
    if _model is not None:
        return _model

    with _model_lock:
        if _model is not None:
            return _model

        errors: list[str] = []
        for device, compute_type in device_candidates():
            started = time.monotonic()
            try:
                _model = WhisperModel(
                    MODEL_NAME,
                    device=device,
                    compute_type=compute_type,
                    download_root=MODEL_DIR,
                )
                _model_info = {
                    "loaded": True,
                    "model": MODEL_NAME,
                    "device": device,
                    "compute_type": compute_type,
                    "load_ms": int((time.monotonic() - started) * 1000),
                    "load_error": None,
                }
                return _model
            except Exception as exc:
                errors.append(f"{device}/{compute_type}: {exc}")

        _model_info = {
            **_model_info,
            "loaded": False,
            "load_error": "; ".join(errors),
        }
        raise RuntimeError(_model_info["load_error"] or "ASR model failed to load")


def device_candidates() -> list[tuple[str, str]]:
    if DEVICE_PREF == "cpu":
        return [("cpu", CPU_COMPUTE_TYPE)]
    if DEVICE_PREF == "cuda":
        return [("cuda", CUDA_COMPUTE_TYPE), ("cpu", CPU_COMPUTE_TYPE)]
    if DEVICE_PREF not in {"auto", ""}:
        return [(DEVICE_PREF, os.environ.get("ASR_COMPUTE_TYPE", CPU_COMPUTE_TYPE))]

    candidates: list[tuple[str, str]] = []
    if cuda_available() and (cuda_free_mb() is None or cuda_free_mb() >= MIN_CUDA_FREE_MB):
        candidates.append(("cuda", CUDA_COMPUTE_TYPE))
    candidates.append(("cpu", CPU_COMPUTE_TYPE))
    return candidates


def cuda_available() -> bool:
    if ctranslate2 is None:
        return False
    try:
        return int(ctranslate2.get_cuda_device_count()) > 0
    except Exception:
        return False


def cuda_free_mb() -> int | None:
    try:
        result = subprocess.run(
            ["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            timeout=2,
            check=False,
        )
        if result.returncode != 0:
            return None
        values = [int(item.strip()) for item in result.stdout.splitlines() if item.strip().isdigit()]
        return max(values) if values else None
    except Exception:
        return None


def set_last_latency(value: int) -> None:
    global _last_latency_ms
    _last_latency_ms = value


def clean_text(value: str) -> str:
    return " ".join(value.replace("\n", " ").split()).strip()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "server:app",
        host=os.environ.get("ASR_HOST", "127.0.0.1"),
        port=int(os.environ.get("ASR_PORT", "9123")),
        reload=os.environ.get("ASR_RELOAD", "false").lower() == "true",
    )
