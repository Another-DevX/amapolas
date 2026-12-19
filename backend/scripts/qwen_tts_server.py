#!/usr/bin/env python3
"""Persistent local Qwen3-TTS 1.7B MLX HTTP server bound strictly to 127.0.0.1."""

from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import numpy as np
from mlx_audio.tts.utils import load_model

MODEL_ID = "mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit"
MODEL_SHORT_NAME = "Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit"
HOST = "127.0.0.1"
PORT = int(os.environ.get("QWEN_TTS_PORT", "8765"))
DEFAULT_SPEAKER = "Serena"
DEFAULT_INSTRUCT = (
    "Warm, calm, friendly Colombian woman speaking clearly and naturally at a comfortable pace."
)

_mlx_lock = threading.Lock()
_model: Any = None
_ready = False


def float32_to_wav_bytes(audio: np.ndarray, sample_rate: int) -> bytes:
    """Convert mono float32 audio in [-1, 1] to 16-bit PCM WAV bytes in memory."""
    clipped = np.clip(audio.astype(np.float32, copy=False), -1.0, 1.0)
    pcm16 = (clipped * 32767.0).astype("<i2")

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(int(sample_rate))
        wf.writeframes(pcm16.tobytes())
    return buf.getvalue()


def wav_bytes_to_mp3(wav_bytes: bytes) -> tuple[bytes, str]:
    """Encode WAV bytes to MP3 via ffmpeg; fall back to WAV if ffmpeg fails."""
    try:
        proc = subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-i", "pipe:0", "-f", "mp3", "-b:a", "96k", "pipe:1"],
            input=wav_bytes,
            capture_output=True,
            timeout=15,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout:
            return proc.stdout, "audio/mpeg"
    except Exception as exc:
        print(f"[qwen-tts] ffmpeg mp3 conversion failed, returning wav: {exc}", file=sys.stderr)
    return wav_bytes, "audio/wav"


def synthesize_audio(text: str, speaker: str, instruct: str) -> tuple[bytes, str]:
    """Generate speech with Qwen3-TTS under an MLX GPU lock."""
    with _mlx_lock:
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
    return wav_bytes_to_mp3(wav_bytes)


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
    global _model, _ready

    print(f"[qwen-tts] loading {MODEL_ID} ...", flush=True)
    t0 = time.perf_counter()
    _model = load_model(MODEL_ID)
    _ready = True
    print(f"[qwen-tts] model ready in {time.perf_counter() - t0:.2f}s", flush=True)

    server = ThreadingHTTPServer((HOST, PORT), QwenTtsHandler)
    print(f"[qwen-tts] listening on http://{HOST}:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[qwen-tts] shutting down", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
