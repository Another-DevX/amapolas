#!/usr/bin/env python3
"""Persistent local Qwen3-TTS 1.7B MLX HTTP server bound strictly to 127.0.0.1.

Uses the full-precision VoiceDesign model by default to synthesize a warm,
natural Colombian Spanish voice from a text description. Can also serve a
CustomVoice checkpoint by setting QWEN_TTS_MODEL / QWEN_TTS_SPEAKER.
"""

from __future__ import annotations

import io
import json
import os
import sys
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import numpy as np
from mlx_audio.tts.utils import load_model

MODEL_ID = os.environ.get(
    "QWEN_TTS_MODEL",
    "mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-bf16",
)
MODEL_SHORT_NAME = MODEL_ID.rsplit("/", 1)[-1]
HOST = "127.0.0.1"
PORT = int(os.environ.get("QWEN_TTS_PORT", "8765"))
DEFAULT_SPEAKER = os.environ.get("QWEN_TTS_SPEAKER", "Serena")
DEFAULT_INSTRUCT = os.environ.get(
    "QWEN_TTS_VOICE_PROMPT",
    (
        "Voz femenina colombiana, cálida, cercana y serena, de unos treinta años, "
        "con acento paisa suave y natural. Habla con claridad, sonrisa ligera y "
        "ritmo pausado, como una emprendedora amable que explica con calma."
    ),
)
MAX_TEXT_CHARS = 1200

_mlx_lock = threading.Lock()
_model: Any = None
_model_type = "voice_design"
_ready = False


def normalize_audio(audio: np.ndarray, target_peak: float = 0.92) -> np.ndarray:
    """Raise/normalize voice level consistently and soften the edges to avoid clicks."""
    audio = np.asarray(audio, dtype=np.float32).reshape(-1)
    if audio.size == 0:
        return audio
    peak = float(np.max(np.abs(audio)))
    if peak > 1e-4:
        audio = audio * (target_peak / peak)
    audio = np.clip(audio, -1.0, 1.0)
    fade = min(int(24000 * 0.008), audio.size // 4)
    if fade > 0:
        ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
        audio[:fade] *= ramp
        audio[-fade:] *= ramp[::-1]
    return audio


def float32_to_wav_bytes(audio: np.ndarray, sample_rate: int) -> bytes:
    """Convert mono float32 audio in [-1, 1] to clean 16-bit PCM WAV with gentle lead/tail silence."""
    normalized = normalize_audio(audio)
    lead_pad = np.zeros(int(sample_rate * 0.10), dtype=np.float32)
    tail_pad = np.zeros(int(sample_rate * 0.15), dtype=np.float32)
    padded = np.concatenate([lead_pad, normalized, tail_pad])
    pcm16 = (np.clip(padded, -1.0, 1.0) * 32767.0).astype("<i2")

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(int(sample_rate))
        wf.writeframes(pcm16.tobytes())
    return buf.getvalue()


def synthesize_audio(text: str, speaker: str, instruct: str) -> tuple[bytes, str]:
    """Generate speech with Qwen3-TTS under an MLX GPU lock and return crisp uncompressed WAV."""
    with _mlx_lock:
        if _model_type == "voice_design":
            results = _model.generate_voice_design(
                text=text,
                instruct=instruct,
                language="Spanish",
            )
        else:
            results = _model.generate_custom_voice(
                text=text,
                speaker=speaker,
                language="Spanish",
                instruct=instruct,
            )
        chunks: list[np.ndarray] = []
        sample_rate = 24000
        for result in results:
            if getattr(result, "sample_rate", None):
                sample_rate = int(result.sample_rate)
            arr = np.asarray(result.audio, dtype=np.float32).reshape(-1)
            if arr.size > 0:
                chunks.append(arr)

    if not chunks:
        raise RuntimeError("Qwen3-TTS returned empty audio")

    full_audio = np.concatenate(chunks) if len(chunks) > 1 else chunks[0]
    wav_bytes = float32_to_wav_bytes(full_audio, sample_rate)
    return wav_bytes, "audio/wav"


class QwenTtsHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path.rstrip("/") == "/health":
            self._send_json(
                200,
                {
                    "ok": True,
                    "model": MODEL_SHORT_NAME,
                    "modelId": MODEL_ID,
                    "modelType": _model_type,
                    "ready": _ready,
                },
            )
            return
        self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        if self.path.rstrip("/") != "/tts":
            self._send_json(404, {"ok": False, "error": "Not found"})
            return

        if not _ready or _model is None:
            self._send_json(503, {"ok": False, "error": "Model not ready"})
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(400, {"ok": False, "error": "Invalid Content-Length"})
            return

        if content_length <= 0 or content_length > 64 * 1024:
            self._send_json(400, {"ok": False, "error": "Invalid request body size"})
            return

        try:
            raw_body = self.rfile.read(content_length)
            payload = json.loads(raw_body.decode("utf-8"))
        except Exception:
            self._send_json(400, {"ok": False, "error": "Invalid JSON body"})
            return

        text = str(payload.get("text", "")).strip()
        if not text:
            self._send_json(400, {"ok": False, "error": "Missing text"})
            return
        if len(text) > MAX_TEXT_CHARS:
            self._send_json(400, {"ok": False, "error": "Text too long"})
            return

        speaker = str(payload.get("speaker") or DEFAULT_SPEAKER).strip() or DEFAULT_SPEAKER
        instruct = str(payload.get("instruct") or DEFAULT_INSTRUCT).strip() or DEFAULT_INSTRUCT

        started = time.perf_counter()
        try:
            audio_bytes, content_type = synthesize_audio(text=text, speaker=speaker, instruct=instruct)
        except Exception as exc:
            print(f"[qwen-tts] synthesis error: {exc}", file=sys.stderr, flush=True)
            self._send_json(500, {"ok": False, "error": "TTS synthesis failed"})
            return

        elapsed_ms = int((time.perf_counter() - started) * 1000)
        print(
            f"[qwen-tts] ok {elapsed_ms}ms {len(audio_bytes)}B ({content_type}) chars={len(text)}",
            flush=True,
        )

        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(audio_bytes)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(audio_bytes)

    def log_message(self, format: str, *args: Any) -> None:
        # Suppress noisy per-request access logs; we log synthesis timing explicitly.
        return


def main() -> None:
    global _model, _model_type, _ready

    print(f"[qwen-tts] loading {MODEL_ID} ...", flush=True)
    t0 = time.perf_counter()
    _model = load_model(MODEL_ID)
    _model_type = getattr(getattr(_model, "config", None), "tts_model_type", "voice_design") or "voice_design"
    print(
        f"[qwen-tts] model ready in {time.perf_counter() - t0:.2f}s (type={_model_type})",
        flush=True,
    )
    if os.environ.get("QWEN_TTS_WARMUP", "true").strip().lower() not in ("0", "false", "no"):
        warm_t0 = time.perf_counter()
        try:
            synthesize_audio("Hola, bienvenida a Amapolas.", DEFAULT_SPEAKER, DEFAULT_INSTRUCT)
            print(
                f"[qwen-tts] warmup ready in {time.perf_counter() - warm_t0:.2f}s",
                flush=True,
            )
        except Exception as exc:
            print(f"[qwen-tts] warmup skipped: {exc}", file=sys.stderr, flush=True)
    _ready = True

    server = ThreadingHTTPServer((HOST, PORT), QwenTtsHandler)
    server.daemon_threads = True
    print(f"[qwen-tts] listening on http://{HOST}:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[qwen-tts] shutting down", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
