"""Amapolas demo v2 — dynamic edit driven by the original recordings' own audio.

Design goals
------------
* The people's real voice is the soundtrack. Amapola (ElevenLabs) only frames
  the story: an opening, one bridge, and a closing line.
* No fixed duration: the cut is as long as the story needs.
* Guide attention like a demo editor: smooth push-in on the phone screen at the
  moment something matters, pull back to show the person, cut on speech.
* Be honest: no invented interactions, no sped-up taps, nothing that suggests
  a payment happened that did not. Testnet only.

Timeline units are seconds. Each shot references a source and an in-point.
"""
from __future__ import annotations

import argparse
import json
import math
import subprocess
import textwrap
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "demo-captures/video/edit-v2"
OUT = ROOT / "docs/video"
FPS = 30
W, H = 1280, 720
CREAM, GREEN, CORAL, MUTED = "#FFFCF4", "#064B38", "#C43E24", "#3F6357"
FONT_DIR = Path("/System/Library/Fonts/Supplemental")

parser = argparse.ArgumentParser()
parser.add_argument("--camera", type=Path, required=True, help="IMG_1498.MOV (portrait, HLG)")
parser.add_argument("--screen", type=Path, default=ROOT / "demo-captures/video/phone-learning-original.mp4")
parser.add_argument("--preview-scale", type=float, default=1.0, help="Render at a fraction of size for quick review")
parser.add_argument("--only", default="", help="Comma-separated shot ids to render")
args = parser.parse_args()
WORK.mkdir(parents=True, exist_ok=True)
(OUT / "amapolas-demo-v2").mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------- sources ---
# Normalized intermediates: SDR BT.709, 30 fps, square pixels, muted audio kept
# separately so it can be re-balanced against Amapola's voice.
CAM = WORK / "camera-sdr.mp4"
SCR = WORK / "screen-sdr.mp4"


def run(cmd: list[str], **kw):
    subprocess.run(cmd, check=True, **kw)


def probe(path: Path, entry: str) -> float:
    return float(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", entry,
        "-of", "default=noprint_wrappers=1:nokey=1", str(path)]))


def hlg_to_sdr_lut() -> Path:
    """LUT: inverse HLG -> linear BT.2020 -> BT.709 -> filmic shoulder -> sRGB."""
    lut = WORK / "hlg-to-sdr.cube"
    if lut.exists():
        return lut

    def inverse_hlg(x):
        return x * x / 3 if x <= 0.5 else (math.exp((x - 0.55991073) / 0.17883277) + 0.28466892) / 12

    def srgb(x):
        return 12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055

    m = ((1.6605, -0.5876, -0.0728), (-0.1246, 1.1329, -0.0083), (-0.0182, -0.1006, 1.1187))
    with lut.open("w") as f:
        f.write('TITLE "HLG BT2020 to SDR BT709"\nLUT_3D_SIZE 33\n')
        for b in range(33):
            for g in range(33):
                for r in range(33):
                    lin = [inverse_hlg(v / 32) for v in (r, g, b)]
                    lum = max(1e-6, sum(v * w for v, w in zip(lin, (0.2627, 0.6780, 0.0593))))
                    lin = [v * lum ** 0.2 * 2.0 for v in lin]  # conservative exposure keeps screen text readable
                    rgb = [max(0.0, sum(a * v for a, v in zip(row, lin))) for row in m]
                    out = []
                    for x in rgb:
                        x = min(1.6, x)
                        y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)
                        out.append(srgb(min(1.0, max(0.0, y))))
                    f.write(" ".join(f"{v:.7f}" for v in out) + "\n")
    return lut


def prepare_sources():
    if not CAM.exists():
        lut = hlg_to_sdr_lut()
        run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(args.camera),
             "-map", "0:v:0", "-an", "-vf",
             f"scale=-2:1280:in_color_matrix=bt2020,format=rgb48le,lut3d=file='{lut}',"
             f"format=yuv420p,eq=saturation=0.85,fps={FPS},setsar=1",
             "-c:v", "libx264", "-preset", "medium", "-crf", "18",
             "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", str(CAM)])
    if not SCR.exists():
        run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(args.screen),
             "-map", "0:v:0", "-an", "-vf", f"fps={FPS},scale=-2:1700,setsar=1",
             "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", str(SCR)])
    # Audio stems from the originals (never from re-encoded video).
    for src, dst in ((args.camera, WORK / "cam.m4a"), (args.screen, WORK / "scr.m4a")):
        if not dst.exists():
            run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(src), "-vn",
                 "-c:a", "aac", "-b:a", "192k", str(dst)])


# ---------------------------------------------------------------- style -----
def font(name: str, size: int):
    return ImageFont.truetype(str(FONT_DIR / name), size)


def flower(d: ImageDraw.ImageDraw, x: float, y: float, r: float):
    for dx, dy in ((-0.8, -0.55), (0.65, -0.8), (0.95, 0.7), (-0.7, 0.8)):
        d.ellipse((x + dx * r - r, y + dy * r - r, x + dx * r + r, y + dy * r + r), fill=CORAL)
    d.ellipse((x - 0.55 * r, y - 0.55 * r, x + 0.55 * r, y + 0.55 * r), fill=GREEN)


def rounded_mask(size, radius):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return m


def title_card(*lines: str, kicker: str | None = None, sub: str | None = None) -> Image.Image:
    lines = list(lines)
    im = Image.new("RGB", (W, H), CREAM)
    d = ImageDraw.Draw(im)
    flower(d, 96, 74, 20)
    d.text((134, 50), "Amapolas", font=font("Georgia Bold.ttf", 38), fill=GREEN)
    y = 200
    for text in lines:
        d.text((70, y), text, font=font("Georgia.ttf", 74), fill=GREEN)
        y += 96
    if sub:
        for i, text in enumerate(textwrap.wrap(sub, 62)):
            d.text((74, y + 24 + i * 36), text, font=font("Arial.ttf", 27), fill=MUTED)
    if kicker:
        d.text((74, 636), kicker.upper(), font=font("Arial Bold.ttf", 19), fill=CORAL)
    return im


# ---------------------------------------------------------------- shots -----
# Each shot: source, in-point, duration, framing, and which audio plays.
# Framing modes:
#   full   – fill the 16:9 frame with a blurred backdrop, phone centered (shows the person)
#   zoom   – push in on the phone screen so UI text is legible
#   zoom_x – same, with the focus point biased horizontally (-1..1)
SHOTS: list[dict] = [
    # ACT 1 — Opening: Amapola frames the purpose over the real home screen.
    dict(id="s01", src="card", dur=5.2, card=("Tu negocio,", "en tus manos."), kicker="Amapolas · Piloto en Stellar Testnet",
         sub="Una billetera que se aprende usándola, y que acompaña en cada paso.", audio=("amapola", "v2-01-apertura")),
    dict(id="s02", src="cam", inpt=13.6, dur=7.0, frame="full", audio=("amapola", "v2-01-apertura", 5.2)),

    # ACT 2 — What the app does, in her words (original audio).
    dict(id="s03", src="cam", inpt=4.3, dur=9.0, frame="full", label="Enviar, cobrar y recibir", audio=("cam",)),
    dict(id="s04", src="cam", inpt=15.6, dur=3.2, frame="zoom", label="$54.000 disponibles", audio=("cam", 15.6)),

    # ACT 3 — Guided practice (original screen recording + Amapola's real guide voice).
    dict(id="s05", src="scr", inpt=0.0, dur=5.8, frame="zoom", label="Modo práctica · Sin dinero real", audio=("scr",)),
    dict(id="s06", src="scr", inpt=5.8, dur=6.8, frame="zoom", label="Cobrar", audio=("scr",)),
    dict(id="s07", src="scr", inpt=12.6, dur=5.8, frame="zoom", label="Enviar", audio=("scr",)),
    dict(id="s08", src="scr", inpt=18.4, dur=5.6, frame="zoom", label="Apartados", audio=("scr",)),
    dict(id="s09", src="scr", inpt=24.0, dur=5.4, frame="zoom", label="Movimientos", audio=("scr",)),

    # ACT 4 — Amapola, when you need her (bridge + original voice interaction).
    dict(id="s10", src="card", dur=4.2, card=("Pregunta cuando", "quieras."), kicker=None,
         sub="Por voz o por escrito, sin salir de lo que estabas haciendo.", audio=("amapola", "v2-02-puente")),
    dict(id="s11", src="cam", inpt=20.4, dur=9.0, frame="zoom", label="Amapola, la guía", audio=("cam",)),
    dict(id="s12", src="cam", inpt=29.5, dur=7.6, frame="full", audio=("cam",)),
    dict(id="s13", src="cam", inpt=46.0, dur=12.0, frame="zoom", label="Preguntar por voz", audio=("cam",)),
    dict(id="s14", src="cam", inpt=57.5, dur=11.0, frame="zoom", label="“¿Cómo reviso mis movimientos?”", audio=("cam",)),

    # ACT 5 — Support while sending money (original audio).
    dict(id="s15", src="cam", inpt=69.5, dur=5.0, frame="full", audio=("cam",)),
    dict(id="s16", src="cam", inpt=74.5, dur=10.5, frame="zoom", label="Amapola se asoma antes de enviar", audio=("cam",)),
    dict(id="s17", src="cam", inpt=85.0, dur=8.5, frame="zoom", label="Elegir contacto", audio=("cam",)),
    dict(id="s18", src="cam", inpt=93.5, dur=7.5, frame="zoom", label="Escribir el monto", audio=("cam",)),
    dict(id="s19", src="cam", inpt=101.0, dur=6.0, frame="zoom", label="Revisar antes de confirmar", audio=("cam",)),
    dict(id="s20", src="cam", inpt=107.0, dur=4.6, frame="zoom", label="Tú confirmas", audio=("cam",)),
    dict(id="s21", src="cam", inpt=111.6, dur=6.0, frame="zoom", label="Recibo en Testnet", audio=("cam",)),

    # ACT 6 — Close: her face, then the message.
    dict(id="s22", src="cam", inpt=117.6, dur=7.6, frame="full", audio=("cam",)),
    dict(id="s23", src="card", dur=6.0, card=("Amapolas", "te acompaña."), kicker="Stellar Testnet · Sin dinero real",
         sub="Karen es un personaje ficticio. La app explica; las decisiones son tuyas.", audio=("amapola", "v2-03-cierre")),
]

AUDIO_LEVEL = {"amapola": 0.0, "cam": 3.5, "scr": 6.0}  # dB: lift quiet phone mics toward Amapola


def main():
    prepare_sources()
    scale = args.preview_scale
    only = {s for s in args.only.split(",") if s}
    t0 = 0.0
    segments, audio_parts, captions = [], [], []

    def amapola_gain(fade_in: float):
        return f"volume=0dB,afade=t=in:st=0:d={fade_in:.2f}"

    for shot in SHOTS:
        if only and shot["id"] not in only:
            continue
        dur = shot["dur"]
        seg = WORK / f'{shot["id"]}.mp4'
        vw, vh = int(W * scale) // 2 * 2, int(H * scale) // 2 * 2

        if shot["src"] == "card":
            base = title_card(*shot["card"], kicker=shot["kicker"], sub=shot["sub"])
            base.save(WORK / f'{shot["id"]}.png')
            vf = (f"scale={vw}:{vh},fps={FPS},format=yuv420p")
            run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-loop", "1", "-framerate", str(FPS),
                 "-i", str(WORK / f'{shot["id"]}.png'), "-vf", vf, "-t", f"{dur:.3f}", "-an",
                 "-c:v", "libx264", "-preset", "medium", "-crf", "20", str(seg)])
        else:
            src = CAM if shot["src"] == "cam" else SCR
            kind = shot.get("frame", "full")
            # Source geometry after normalization: camera 720x1280, screen recording 785x1700.
            iw = 720 if shot["src"] == "cam" else 785
            ih = 1280 if shot["src"] == "cam" else 1700
            fit_h = vh if shot.get("frame", "full") != "full" else int(vh * 1.0)
            # Person on camera: the phone sits low in a portrait frame, so bias the fit upward
            # to keep the face in view instead of cropping at the forehead.
            if shot["src"] == "cam" and shot.get("frame", "full") == "full":
                fit_h = int(vh * 1.08)
            fit_w = int(round(iw * fit_h / ih / 2)) * 2
            # Foreground: the portrait video fits the frame height.
            if kind == "full":
                # Person on camera: softly blurred, desaturated copy of the shot as backdrop.
                chain = [f"[0:v]split=2[a][b]",
                         f"[a]scale={fit_w}:{fit_h},setsar=1[fg0]",
                         f"[b]scale={vw}:{vh}:force_original_aspect_ratio=increase,crop={vw}:{vh},"
                         f"gblur=sigma=34,eq=brightness=-0.04:saturation=0.55[bg]",
                         # Anchor slightly above center so faces are not cropped; gentle drift
                         # keeps a handheld shot from feeling frozen.
                         f"[bg][fg0]overlay=x='(W-w)/2':y='(H-h)*0.62+3*sin(t/2.2)':eval=frame[v]"]
            else:
                # Screen focus: clean brand field, device enlarged, eased push-in on entry.
                z = 1.32 if shot["src"] == "cam" else 1.42
                zw, zh = int(fit_w * z) // 2 * 2, int(fit_h * z) // 2 * 2
                fy = 0.46 if shot["src"] == "cam" else 0.5
                chain = [f"color=c={CREAM[1:]}:s={vw}x{vh}:r={FPS}[bg]",
                         f"[0:v]scale={zw}:{zh},setsar=1[fgz]",
                         f"[bg][fgz]overlay=x='(W-w)/2':y='(H-h)*{fy}"
                         f"+(1-min(1,max(0,(t-0.15)/1.1)))*36':eval=frame[v]"]
            # Base composition ends at [v]; wrap it as yuv420p only when no label follows.
            if not shot.get("label"):
                vf = ";".join(chain) + f";[v]fps={FPS},format=yuv420p[vout]"
            label = shot.get("label")
            inputs = ["-ss", f"{shot['inpt']:.3f}", "-i", str(src)]
            if label:
                # Lower-third label: a coral tick + step text on a cream pill. It slides in
                # over 0.35 s, rests for the shot, and fades out over the last 0.3 s.
                pad_x, pad_y, tick = 26, 14, 6
                f_lab = font("Arial Bold.ttf", int(34 * scale))
                tw = int(f_lab.getlength(label))
                lw, lh = tw + pad_x * 2 + tick + 16, int(34 * scale) + pad_y * 2
                lab = Image.new("RGBA", (lw, lh), (0, 0, 0, 0))
                dl = ImageDraw.Draw(lab)
                dl.rounded_rectangle((0, 0, lw - 1, lh - 1), radius=lh // 2, fill=(255, 252, 244, 236))
                dl.rounded_rectangle((pad_x, lh // 2 - 15, pad_x + tick, lh // 2 + 15), radius=3, fill=CORAL)
                dl.text((pad_x + tick + 16, pad_y - 2), label, font=f_lab, fill=GREEN)
                lab_path = WORK / f'{shot["id"]}.label.png'
                lab.save(lab_path)
                lx = 64 * scale
                ly = H * scale - lh - 56 * scale
                inputs += ["-loop", "1", "-framerate", str(FPS), "-i", str(lab_path)]
                chain += [f"[1:v]format=rgba,fade=t=in:st=0:d=0.35:alpha=1,"
                          f"fade=t=out:st={dur - 0.3:.3f}:d=0.3:alpha=1[laba]",
                          f"[v][laba]overlay=x='{lx}-(1-min(1,t/0.35))*40':y='{ly}':eval=frame,format=yuv420p[vfinal]"]
                vf = ";".join(chain)
            run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *inputs,
                 "-filter_complex", vf, "-map", "[vfinal]" if shot.get("label") else "[vout]",
                 "-an", "-t", f"{dur:.3f}",
                 "-c:v", "libx264", "-preset", "medium", "-crf", "20", str(seg)])

        # ---- audio for this shot -------------------------------------------------
        spec = shot["audio"]
        if spec[0] == "amapola":
            clip = ROOT / "demo-captures/video/audio-v2" / f"{spec[1]}.mp3"
            offset = spec[2] if len(spec) > 2 else 0.0
            af = f"atrim=start={offset:.3f}:duration={dur:.3f},asetpts=N/SR/TB," \
                 f"afade=t=in:st=0:d=0.12,afade=t=out:st={dur - 0.35:.3f}:d=0.35"
            src_path = clip
        else:
            src_path = WORK / f"{shot['src']}.m4a"
            # Cut on the speech: 60 ms fades remove clicks without audible pumping.
            af = (f"atrim=start={shot['inpt']:.3f}:duration={dur:.3f},asetpts=N/SR/TB,"
                  f"highpass=f=70,volume={AUDIO_LEVEL[shot['src']]}dB,"
                  f"afade=t=in:st=0:d=0.06,afade=t=out:st={dur - 0.08:.3f}:d=0.08")
        aout = WORK / f'{shot["id"]}.m4a'
        run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(src_path), "-vn", "-af", af,
             "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "192k", str(aout)])
        audio_parts.append(aout)
        segments.append(seg)
        captions.append((shot, t0, dur))
        print(f"{shot['id']:>4}  {t0:6.2f}s +{dur:5.2f}s  {shot['src']:<4} {shot.get('label', '')}", flush=True)
        t0 += dur

    if only:
        return
    total = t0
    concat = WORK / "concat.txt"
    concat.write_text("".join(f"file '{p}'\n" for p in segments))
    aconcat = WORK / "audio-concat.txt"
    aconcat.write_text("".join(f"file '{p}'\n" for p in audio_parts))
    final = OUT / "amapolas-demo-v2" / "amapolas-demo.mp4"
    run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(concat),
         "-f", "concat", "-safe", "0", "-i", str(aconcat), "-map", "0:v:0", "-map", "1:a:0",
         "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", f"{total:.3f}", "-movflags", "+faststart", str(final)])
    (OUT / "amapolas-demo-v2" / "captions.json").write_text(json.dumps(
        [{"id": s["id"], "start": round(a, 2), "end": round(a + d, 2), "label": s.get("label", "")} for s, a, d in captions],
        indent=2, ensure_ascii=False))
    print(f"Final: {final}  {total:.2f}s", flush=True)


if __name__ == "__main__":
    main()
