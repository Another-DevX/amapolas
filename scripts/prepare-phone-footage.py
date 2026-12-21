"""Prepare the user's portrait phone videos without modifying either original."""
import argparse
import math
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "demo-captures/video/phone-edit"
WORK.mkdir(parents=True, exist_ok=True)
parser = argparse.ArgumentParser()
parser.add_argument("--support", type=Path, required=True)
args = parser.parse_args()

# Convert the iPhone's HLG / BT.2020 footage to SDR / BT.709.
# The LUT incorporates inverse HLG, gamut conversion, a soft highlight shoulder,
# and the SDR transfer curve. Source rotation is handled by FFmpeg.
lut = WORK / "hlg-to-sdr.cube"
def inverse_hlg(x):
    return x*x/3 if x <= 0.5 else (math.exp((x-0.55991073)/0.17883277)+0.28466892)/12

def srgb(x):
    return 12.92*x if x <= 0.0031308 else 1.055*x**(1/2.4)-0.055

with lut.open("w") as f:
    f.write('TITLE "HLG BT2020 to SDR BT709"\nLUT_3D_SIZE 33\n')
    for b in range(33):
        for g in range(33):
            for r in range(33):
                rgb = [inverse_hlg(x/32) for x in (r,g,b)]
                luminance = max(1e-6, sum(v*w for v,w in zip(rgb,(0.2627,0.6780,0.0593))))
                # A conservative exposure preserves text on the bright phone screen.
                rgb = [v*luminance**0.2*2.0 for v in rgb]
                converted = [sum(a*v for a,v in zip(row,rgb)) for row in (
                    (1.6605,-0.5876,-0.0728),(-0.1246,1.1329,-0.0083),(-0.0182,-0.1006,1.1187))]
                values = []
                for x in converted:
                    x = max(0,x)
                    mapped = (x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14)
                    values.append(srgb(min(1,max(0,mapped))))
                f.write(" ".join(f"{v:.7f}" for v in values)+"\n")

def run(*cmd):
    subprocess.run(list(map(str,cmd)),check=True)

normalized = WORK / "support-sdr.mp4"
run("ffmpeg","-hide_banner","-loglevel","error","-y","-i",args.support,
    "-map","0:v:0","-an","-vf",
    f"scale=-2:960:in_color_matrix=bt2020,format=rgb48le,lut3d=file='{lut}',format=yuv420p,eq=saturation=0.85,fps=30,setsar=1",
    "-c:v","libx264","-preset","fast","-crf","21","-color_primaries","bt709",
    "-color_trc","bt709","-colorspace","bt709","-movflags","+faststart",normalized)

learning = ROOT / "demo-captures/video/phone-learning-original.mp4"
# Each excerpt plays at normal speed, then holds its final frame for explanation.
# No duplicate actions or simulated payments are inserted.
cuts = [
    ("learning-1.mp4",learning,0,10),
    ("learning-2.mp4",learning,10,12),
    ("learning-3.mp4",learning,20,12),
    ("support-1.mp4",normalized,70,20),
    ("support-2.mp4",normalized,44,20),
    ("support-3.mp4",normalized,94,20),
]
for name,source,start,length in cuts:
    run("ffmpeg","-hide_banner","-loglevel","error","-y","-ss",start,"-i",source,
        "-map","0:v:0","-an","-vf",
        "fps=30,scale=-2:960,setsar=1,tpad=stop_mode=clone:stop_duration=20",
        "-t","20","-c:v","libx264","-preset","fast","-crf","21",
        "-pix_fmt","yuv420p","-movflags","+faststart",WORK/name)
    print("Prepared:",name,flush=True)
