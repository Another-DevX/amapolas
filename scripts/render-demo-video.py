"""Render the three-minute demo from authored cards, real recordings and ElevenLabs audio.

Requires Pillow and ffmpeg/ffprobe. Run from any directory after capture and narration.
"""
import argparse
import json
from pathlib import Path
import subprocess
import textwrap
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
STORY = json.loads((ROOT / "docs/video/storyboard.json").read_text())
WORK = ROOT / "demo-captures/video/render"
WORK.mkdir(parents=True, exist_ok=True)
OUT = ROOT / "docs/video"
CREAM, GREEN, CORAL, MUTED = "#FFFCF4", "#064B38", "#C43E24", "#41665B"
FONTS = Path("/System/Library/Fonts/Supplemental")
parser = argparse.ArgumentParser()
parser.add_argument("--cards-only", action="store_true")
options = parser.parse_args()

def run(*args):
    subprocess.run(list(map(str, args)), check=True)

def font(name, size):
    return ImageFont.truetype(str(FONTS / name), size)

def duration(file):
    return float(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", str(file),
    ]))

def flower(draw, x, y, radius=18):
    # An authored botanical mark, not a portrait or a generated photograph.
    for dx, dy in [(-12, -8), (10, -12), (14, 10), (-10, 12)]:
        draw.ellipse((x+dx-radius, y+dy-radius, x+dx+radius, y+dy+radius), fill=CORAL)
    draw.ellipse((x-8, y-8, x+8, y+8), fill=GREEN)

def card(scene, index):
    image = Image.new("RGB", (1280, 720), CREAM)
    d = ImageDraw.Draw(image)
    flower(d, 92, 70, 15)
    d.text((132, 48), "Amapolas", font=font("Georgia Bold.ttf", 36), fill=GREEN)
    d.multiline_text((64, 190), scene["title"], font=font("Georgia.ttf", 57),
                     fill=GREEN, spacing=12)
    d.multiline_text((68, 466), scene["caption"], font=font("Arial.ttf", 25),
                     fill=MUTED, spacing=12)
    d.line((68, 596, 820, 596), fill="#D5DDD3", width=2)
    d.text((68, 618), f'{index // 3 + 1}/3  ·  {scene["chapter"]}',
           font=font("Arial Bold.ttf", 22), fill=GREEN)
    d.text((68, 666), "Karen: personaje ficticio · Stellar Testnet · Sin dinero real",
           font=font("Arial.ttf", 17), fill=MUTED)
    if scene.get("visualText"):
        d.rounded_rectangle((892, 112, 1232, 584), radius=40, fill="#F6EBD7")
        y = 174
        for line in scene["visualText"].splitlines():
            wrapped = textwrap.fill(line, width=19)
            d.multiline_text((918, y), wrapped, font=font("Georgia.ttf", 28),
                             fill=GREEN, spacing=7)
            y += 118
    else:
        d.rounded_rectangle((842, 26, 1234, 694), radius=34, fill=GREEN)
    file = WORK / f'{scene["id"]}.png'
    image.save(file)
    return file

def stamp(seconds):
    milliseconds = round(seconds * 1000)
    hours, milliseconds = divmod(milliseconds, 3600000)
    minutes, milliseconds = divmod(milliseconds, 60000)
    seconds, milliseconds = divmod(milliseconds, 1000)
    return f"{hours:02}:{minutes:02}:{seconds:02},{milliseconds:03}"

segments, subtitles = [], []
for index, scene in enumerate(STORY["scenes"]):
    audio = ROOT / "demo-captures/video/audio" / f'{scene["id"]}.mp3'
    audio_duration = duration(audio)
    if audio_duration > 19.3:
        raise ValueError(f'{scene["id"]}: narration {audio_duration:.2f}s exceeds its 20s slot. Shorten and regenerate.')
    background = card(scene, index)
    if options.cards_only:
        print(background, flush=True)
        continue
    target = WORK / f'{scene["id"]}.mp4'
    args = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
             "-loop", "1", "-framerate", "30", "-i", background]
    if scene.get("video"):
        video = ROOT / scene["video"]
        if duration(video) < scene.get("videoStart", 0) + 19.7:
            raise ValueError(f"Not enough real footage in {video}")
        args += ["-ss", str(scene.get("videoStart", 0)), "-i", video]
        filters = (
            "[1:v]scale=-2:640,setsar=1,fps=30[phone];"
            "[0:v][phone]overlay=x=1038-overlay_w/2:y=40,format=yuv420p[v]"
        )
        args += ["-filter_complex", filters, "-map", "[v]", "-an"]
    else:
        args += ["-vf", "format=yuv420p", "-map", "0:v", "-an"]
    args += ["-t", "20", "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-threads", "2",
             "-r", "30", "-movflags", "+faststart", target]
    run(*args)
    segments.append(target)
    # External captions cover the same narration, split into readable phrases.
    words = scene["narration"].split()
    chunks = [" ".join(words[start:start+9]) for start in range(0, len(words), 9)]
    for j, chunk in enumerate(chunks):
        start = index * 20 + 0.5 + audio_duration * j / len(chunks)
        end = index * 20 + 0.5 + audio_duration * (j+1) / len(chunks)
        subtitles.append(f"{len(subtitles)+1}\n{stamp(start)} --> {stamp(end)}\n{chunk}\n")
    print(f"Rendered {scene['id']} ({audio_duration:.2f}s narration)", flush=True)

if options.cards_only:
    sys.exit(0)

concat = WORK / "concat.txt"
concat.write_text("".join(f"file '{file}'\n" for file in segments))
run("ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "concat",
    "-safe", "0", "-i", concat, "-i", OUT / "narracion-3min.mp3",
    "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac",
    "-b:a", "160k", "-t", "180", "-movflags", "+faststart",
    OUT / "amapolas-demo-3min.mp4")
(OUT / "amapolas-demo-3min.srt").write_text("\n".join(subtitles))
run("ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", "140",
    "-i", OUT / "amapolas-demo-3min.mp4", "-frames:v", "1", OUT / "poster.jpg")
print(f"Final duration: {duration(OUT / 'amapolas-demo-3min.mp4'):.2f}s", flush=True)
