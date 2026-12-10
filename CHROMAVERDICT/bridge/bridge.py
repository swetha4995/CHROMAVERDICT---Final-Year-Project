"""
CHROMAVERDICT bridge: ESP32 (USB serial) -> Supabase cloud database.

The ESP32 firmware prints one JSON line per measurement when it is in JSON
mode. This script:
  1. finds the ESP32 serial port automatically (or uses SERIAL_PORT),
  2. switches the firmware to JSON output (sends "j"),
  3. uploads a reading every UPLOAD_EVERY_SECONDS through the secure
     ingest_reading() database function (device token, publishable key only),
  4. keeps an offline queue and retries with back-off if the internet drops,
  5. reconnects automatically if the USB cable is unplugged and plugged back.

Usage:
    pip install -r requirements.txt
    python bridge.py            (settings are read from .env next to this file)
    python bridge.py --dry-run  (read the ESP32 but do not upload)

Close the Arduino Serial Monitor first: only one program can use the COM port.
"""
from __future__ import annotations

import argparse
import collections
import json
import os
import signal
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

try:
    import serial
    from serial.tools import list_ports
except ImportError:  # pragma: no cover
    sys.exit("pyserial is missing. Run:  pip install -r requirements.txt")

HERE = Path(__file__).resolve().parent
ESP32_USB_IDS = {(0x1A86, 0x55D4), (0x1A86, 0x7523), (0x10C4, 0xEA60), (0x0403, 0x6001), (0x303A, 0x1001)}
BAUD = 115200
MAX_QUEUE = 500  # readings kept while offline


# --------------------------------------------------------------------------
# Settings
# --------------------------------------------------------------------------
def load_env(path: Path) -> dict[str, str]:
    env: dict[str, str] = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            env[key.strip()] = value.strip().strip('"').strip("'")
    env.update({k: v for k, v in os.environ.items() if k.startswith(("SUPABASE_", "DEVICE_", "SERIAL_", "UPLOAD_"))})
    return env


class Settings:
    def __init__(self, env: dict[str, str], args: argparse.Namespace):
        self.url = env.get("SUPABASE_URL", "").rstrip("/")
        self.key = env.get("SUPABASE_PUBLISHABLE_KEY", "")
        self.device_id = env.get("DEVICE_ID", "chromaverdict-esp32-01")
        self.token = env.get("DEVICE_TOKEN", "")
        self.port = args.port or env.get("SERIAL_PORT", "auto")
        self.every = max(2.0, float(args.every or env.get("UPLOAD_EVERY_SECONDS", "4")))
        self.dry_run = args.dry_run
        missing = [n for n, v in (("SUPABASE_URL", self.url), ("SUPABASE_PUBLISHABLE_KEY", self.key),
                                  ("DEVICE_TOKEN", self.token)) if not v]
        if missing and not self.dry_run:
            sys.exit(f"Missing settings in .env: {', '.join(missing)}")


# --------------------------------------------------------------------------
# Console output
# --------------------------------------------------------------------------
COLORS = {"OPTIMAL": "\033[92m", "SUITABLE (DEMO)": "\033[94m", "CAUTION": "\033[93m", "NOT SUITABLE": "\033[91m"}
RESET = "\033[0m"
if os.name == "nt":
    os.system("")  # enable ANSI colours in Windows terminals


def log(msg: str) -> None:
    print(f"{time.strftime('%H:%M:%S')}  {msg}", flush=True)


def fmt(v, d=1):
    return "  --  " if v is None else f"{v:{6 + d}.{d}f}"


# --------------------------------------------------------------------------
# Serial
# --------------------------------------------------------------------------
def find_port(preferred: str) -> str | None:
    if preferred and preferred.lower() != "auto":
        return preferred
    for p in list_ports.comports():
        if (p.vid, p.pid) in ESP32_USB_IDS:
            return p.device
    return None


def open_serial(settings: Settings) -> serial.Serial:
    while True:
        port = find_port(settings.port)
        if port:
            try:
                ser = serial.Serial(port, BAUD, timeout=1)
                ser.dtr = False
                ser.rts = False
                time.sleep(0.5)
                ser.reset_input_buffer()
                ser.write(b"j\n")  # switch firmware to JSON output
                log(f"Connected to ESP32 on {port} - JSON mode requested")
                return ser
            except serial.SerialException as exc:
                msg = str(exc)
                if "PermissionError" in msg or "Access is denied" in msg:
                    log(f"{port} is busy - close the Arduino Serial Monitor. Retrying in 5 s")
                else:
                    log(f"Cannot open {port}: {msg}. Retrying in 5 s")
        else:
            log("ESP32 not found - check the USB cable. Retrying in 5 s")
        time.sleep(5)


# --------------------------------------------------------------------------
# Upload
# --------------------------------------------------------------------------
class Uploader:
    def __init__(self, settings: Settings):
        self.s = settings
        self.queue: collections.deque[dict] = collections.deque(maxlen=MAX_QUEUE)
        self.backoff_until = 0.0
        self.failures = 0
        self.sent = 0

    def _post(self, payload: dict) -> tuple[bool, str]:
        body = json.dumps({"p_device_id": self.s.device_id, "p_token": self.s.token, "p_payload": payload}).encode()
        req = urllib.request.Request(
            f"{self.s.url}/rest/v1/rpc/ingest_reading", data=body, method="POST",
            headers={"apikey": self.s.key, "Authorization": f"Bearer {self.s.key}",
                     "Content-Type": "application/json", "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return True, resp.read().decode(errors="replace")
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode(errors="replace")
            if "rate limited" in detail:
                return True, "rate-limited (skipped)"
            if "invalid device credentials" in detail:
                sys.exit("Upload refused: invalid DEVICE_TOKEN / DEVICE_ID. Check bridge/.env and database/schema.sql.")
            if exc.code == 404 and "ingest_reading" in detail:
                return False, "database not initialised - run database/schema.sql in Supabase"
            return False, f"HTTP {exc.code}: {detail[:160]}"
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            return False, f"network error: {exc}"

    def submit(self, payload: dict) -> None:
        self.queue.append(payload)
        self.flush()

    def flush(self) -> None:
        if self.s.dry_run:
            self.queue.clear()
            return
        if time.time() < self.backoff_until:
            return
        while self.queue:
            ok, info = self._post(self.queue[0])
            if not ok:
                self.failures += 1
                wait = min(60, 2 ** min(self.failures, 6))
                self.backoff_until = time.time() + wait
                log(f"Upload failed ({info}). {len(self.queue)} queued, retry in {wait}s")
                return
            self.queue.popleft()
            self.failures = 0
            self.sent += 1
            if len(self.queue) > 0 and len(self.queue) % 25 == 0:
                log(f"Catching up... {len(self.queue)} queued")
                time.sleep(1.05)  # respect the 1 reading/second server limit


# --------------------------------------------------------------------------
# Main loop
# --------------------------------------------------------------------------
def summarise(p: dict) -> str:
    light, temp, hum = p.get("light", {}), p.get("temperature", {}), p.get("humidity", {})
    overall = p.get("overall", "?")
    mark = lambda ch: {"SIM": "*", "HOLD": "^"}.get(ch.get("source"), " ")
    return (f"light {fmt(light.get('value'), 0)} lux{mark(light)} | temp {fmt(temp.get('value'))} C{mark(temp)} | "
            f"hum {fmt(hum.get('value'))} %{mark(hum)} | {COLORS.get(overall, '')}{overall}{RESET}"
            f"   (* simulated, ^ held)")


_active: dict = {}


def stop(*_):
    """Ctrl+C: put the ESP32 back in table mode so the Arduino Serial Monitor shows the normal table."""
    print()
    ser = _active.get("ser")
    try:
        if ser and ser.is_open:
            ser.write(b"t\n")
            ser.flush()
            ser.close()
    except Exception:
        pass
    log("Bridge stopped. ESP32 switched back to table output.")
    sys.exit(0)


def run(settings: Settings) -> None:
    uploader = Uploader(settings)
    log(f"CHROMAVERDICT bridge -> {settings.url or '(dry run)'} as '{settings.device_id}', "
        f"upload every {settings.every:.0f}s{' [DRY RUN]' if settings.dry_run else ''}")
    ser = open_serial(settings)
    _active["ser"] = ser
    last_upload = 0.0
    last_json = time.time()

    def reconnect() -> serial.Serial:
        log("USB connection lost (cable, reset or another program took the port) - reconnecting")
        try:
            ser.close()
        except Exception:
            pass
        new = open_serial(settings)
        _active["ser"] = new
        return new

    while True:
        try:
            raw = ser.readline()
        except (serial.SerialException, OSError):
            ser = reconnect()
            last_json = time.time()
            continue

        line = raw.decode(errors="replace").strip()
        if line.startswith("{") and line.endswith("}"):
            try:
                payload = json.loads(line)
            except json.JSONDecodeError:
                continue
            last_json = time.time()
            payload["firmware"] = "stage1-v3"
            now = time.time()
            if now - last_upload >= settings.every:
                last_upload = now
                uploader.submit(payload)
                status = "dry run" if settings.dry_run else "queued" if uploader.queue else "sent"
                log(f"{summarise(payload)}  [{status} #{uploader.sent}]")
        elif time.time() - last_json > 8:
            # Firmware restarted or still in table mode: ask for JSON again.
            try:
                ser.write(b"j\n")
            except (serial.SerialException, OSError):
                ser = reconnect()
            last_json = time.time()

        uploader.flush()


def main() -> None:
    parser = argparse.ArgumentParser(description="CHROMAVERDICT ESP32 -> Supabase bridge")
    parser.add_argument("--port", help="serial port, e.g. COM5 (default: auto-detect)")
    parser.add_argument("--every", type=float, help="seconds between uploads (default 4)")
    parser.add_argument("--dry-run", action="store_true", help="read the ESP32 but do not upload")
    args = parser.parse_args()
    settings = Settings(load_env(HERE / ".env"), args)
    signal.signal(signal.SIGINT, stop)
    run(settings)


if __name__ == "__main__":
    main()
