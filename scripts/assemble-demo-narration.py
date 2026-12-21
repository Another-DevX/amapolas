"""Assemble nine ElevenLabs clips into the 180-second recording guide."""
import json
from pathlib import Path
import subprocess
import textwrap
import wave

ROOT = Path(__file__).resolve().parents[1]
story = json.loads((ROOT / "docs/video/storyboard.json").read_text())
work = ROOT / "demo-captures/video/narration"
work.mkdir(parents=True, exist_ok=True)
files = []
script = ["# Guion de grabación — Amapolas", "",
          "**Duración: 3 minutos. Voz: Lina, ElevenLabs.**",
          "Karen es un personaje ficticio. Todo el piloto usa Stellar Testnet, sin dinero real.", "",
          "## Qué grabar en el teléfono", "",
          "- Graba en vertical, con el grabador nativo, a 1080p y 30 fps si está disponible.",
          "- Mantén el USB conectado, el backend y Metro activos.",
          "- Activa No molestar para evitar notificaciones personales.",
          "- Elige audio multimedia; evita activar el micrófono del grabador para no competir con Hablar.",
          "- Envía dos clips de al menos un minuto, o uno continuo con ambos recorridos.",
          "- No hace falta sincronizar cada toque: se ajustará en el montaje.", "",
          "### Clip 1: aprendizaje", "",
          "Inicio → Guía → Entrar a modo práctica → recorrer los cinco pasos.",
          "Deja unos segundos en cada pantalla y termina en Movimientos.", "",
          "### Clip 2: apoyo durante operaciones", "",
          "Inicio → Enviar → tocar el consejo de Amapola → Si me presionan para enviar.",
          "Expande y contrae la cápsula. Cierra, abre la guía y prueba Hablar.",
          "Di «¿Qué debo revisar antes de enviar?» y termina la grabación de voz.",
          "Finalmente muestra Cobrar → $15.000 → Revisar → QR pendiente.",
          "No hace falta confirmar una transferencia ni mostrar un pago recibido.", "",
          "## Narración", ""]
for index, scene in enumerate(story["scenes"]):
    source = ROOT / "demo-captures/video/audio" / f'{scene["id"]}.mp3'
    out = work / f'{index:02}.wav'
    subprocess.run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(source),
        "-af", "loudnorm=I=-16:LRA=11:TP=-1.5,aresample=48000,adelay=500:all=1,apad=whole_dur=20,atrim=duration=20,asetpts=N/SR/TB",
        "-ar", "48000", "-ac", "2", str(out),
    ], check=True)
    # Pin the PCM sample count, independent of filter latency or encoder padding.
    with wave.open(str(out), "rb") as audio:
        params = audio.getparams()
        pcm = audio.readframes(audio.getnframes())
    expected_bytes = 20 * 48000 * params.nchannels * params.sampwidth
    if len(pcm) > expected_bytes:
        raise ValueError(f"{scene['id']} exceeds its 20-second narration slot.")
    with wave.open(str(out), "wb") as audio:
        audio.setparams(params)
        audio.writeframes(pcm + bytes(expected_bytes - len(pcm)))
    files.append(out)
    start, end = index * 20, (index + 1) * 20
    script += [f'### {start//60:02}:{start%60:02}–{end//60:02}:{end%60:02} · {scene["title"].replace(chr(10), " ")}', "",
               scene["narration"], ""]
manifest = work / "concat.txt"
manifest.write_text("".join(f"file '{file}'\n" for file in files))
subprocess.run([
    "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "concat",
    "-safe", "0", "-i", str(manifest), "-c:a", "libmp3lame", "-b:a", "160k",
    str(ROOT / "docs/video/narracion-3min.mp3"),
], check=True)
(ROOT / "docs/video/GUION.md").write_text("\n".join(script))
print("Created docs/video/narracion-3min.mp3 and docs/video/GUION.md")
