# Local Watch ASR

This service receives short Wear OS audio clips, transcribes them with Faster-Whisper, and returns text for the local Gemma/Ollama watch talk route.

Use Python 3.11:

```powershell
py -3.11 -m venv .venv-asr
.\.venv-asr\Scripts\python.exe -m pip install --upgrade pip
.\.venv-asr\Scripts\python.exe -m pip install -r asr\requirements.txt
.\.venv-asr\Scripts\python.exe asr\server.py
```

Default settings:

- `ASR_MODEL=small`
- `ASR_DEVICE=auto`
- `ASR_CPU_COMPUTE_TYPE=int8`
- `ASR_CUDA_COMPUTE_TYPE=int8_float16`
- `ASR_MIN_CUDA_FREE_MB=1800`
- `ASR_PORT=9123`

The `auto` device mode tries CUDA only when CTranslate2 can see CUDA and there is enough free VRAM, then falls back to CPU `int8`.

Health check:

```powershell
Invoke-RestMethod http://127.0.0.1:9123/health
```
