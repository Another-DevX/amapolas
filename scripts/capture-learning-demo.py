"""Record the 60-second learning journey on the existing 1080x2340 demo emulator."""
from pathlib import Path
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]
ADB = ["adb", "-s", "emulator-5554"]

def adb(*args):
    return subprocess.run(ADB + list(args), check=True, capture_output=True)

def tap(x, y):
    adb("shell", "input", "tap", str(x), str(y))

assert b"1080x2340" in adb("shell", "wm", "size").stdout, "Demo coordinates require 1080x2340."
adb("shell", "am", "force-stop", "com.amapolas.pilot")
adb("shell", "am", "start", "-n", "com.amapolas.pilot/.MainActivity")
time.sleep(7)
out = ROOT / "demo-captures/video"
out.mkdir(parents=True, exist_ok=True)
recorder = subprocess.Popen(ADB + [
    "shell", "screenrecord", "--size", "720x1560", "--bit-rate", "4000000",
    "--time-limit", "61", "/sdcard/amapolas-learning.mp4",
])
started = time.monotonic()
actions = [
    (2, 540, 2140),       # Open guide.
    (5, 540, 1685),       # Enter practice.
    (10, 450, 2130),      # Balance -> charge.
    (22, 540, 1970),      # Charge -> send.
    (34, 540, 1970),      # Send -> pockets.
    (46, 540, 1970),      # Pockets -> history.
    (57, 540, 1970),      # Finish without confirming a transaction.
]
for at, x, y in actions:
    time.sleep(max(0, at - (time.monotonic() - started)))
    tap(x, y)
recorder.wait(timeout=15)
adb("pull", "/sdcard/amapolas-learning.mp4", str(out / "learning.mp4"))
print(out / "learning.mp4")
