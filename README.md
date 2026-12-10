# CHROMAVERDICT – IoT-Assisted Test Strip Analysis

**CHROMAVERDICT-IoT: an IoT-assisted smartphone framework for reliable test-strip analysis.**
Final Year Project – Department of Computer Science and Engineering (IoT).

Lighting, temperature and humidity change how a colorimetric test strip (for example a
pH 1–14 strip) looks and reacts, which can lead to a wrong reading. CHROMAVERDICT monitors these
conditions with an ESP32 and sensors, compares them with minimum and maximum limits, raises
alerts, and gives one overall status that says whether the conditions are right for reading the
strip. Smartphone image analysis is a later stage of the project.

> **Current stage: Stage 1 – Test Environment Monitor**
> ESP32 + DHT11 (temperature, humidity) + light channel (BH1750 or built-in simulation mode).
> Output in the Arduino IDE Serial Monitor.

![Serial Monitor output](CHROMAVERDICT/docs/serial_monitor_output.jpg)

---

## Contents
1. [Features](#1-features)
2. [Hardware](#2-hardware)
3. [Wiring / connections](#3-wiring--connections)
4. [Software setup (one time)](#4-software-setup-one-time)
5. [How to run](#5-how-to-run)
6. [Reading the output](#6-reading-the-output)
7. [Commands](#7-commands)
8. [Limits, alerts and overall status](#8-limits-alerts-and-overall-status)
9. [Light channel: sensor or simulation mode](#9-light-channel-sensor-or-simulation-mode)
10. [Troubleshooting](#10-troubleshooting)
11. [Project structure](#11-project-structure)
12. [Roadmap](#12-roadmap)

---

## 1. Features
- **Three environment channels:** light (lux), temperature (°C), humidity (%RH), sampled every 2 s.
- **Separate minimum and maximum limits** for every channel, plus a warning band near each limit.
- **Alerts** such as *LOW BRIGHTNESS*, *HIGH BRIGHTNESS*, *ROOM TEMPERATURE TOO HIGH/LOW*,
  *HUMIDITY TOO HIGH/LOW*, each with an **Action** telling the user what to do.
- **Event log** lines when an alert is raised or cleared, with hysteresis so alerts don't flicker.
- **Overall status** after every measurement: **OPTIMAL / SUITABLE (DEMO) / CAUTION / NOT SUITABLE**.
- **Status LED** (on-board blue LED): fast blink = alert, slow blink = warning.
- **Three output formats:** detailed table, CSV (paste into Excel), JSON (for the future app / BLE).
- **Limits can be changed live** from the Serial Monitor (`set temp max 30`).
- **Robust sensor handling:** short DHT11 dropouts reuse the last value (HOLD), light values are
  smoothed with a 5-sample moving average, and the CSV/JSON outputs record each value's source.
- **Light simulation mode:** realistic light values for development and demos, switchable to the real
  BH1750 with one setting (see [section 9](#9-light-channel-sensor-or-simulation-mode)).

## 2. Hardware
| Part | Qty | Purpose |
|------|-----|---------|
| ESP32-WROOM-32 DevKit V1 (USB-C, CH9102 USB chip) | 1 | Microcontroller |
| DHT11 module (3-pin) | 1 | Temperature and humidity |
| BH1750 (GY-302) module | 1 | Light intensity (lux) |
| Breadboard (400 / 830 points) | 1 | Connections |
| Jumper wires (male-male and male-female) | set | Connections |
| USB-C data cable | 1 | Power + programming |
| pH 1–14 test strips, white LEDs + 100 Ω, black box, butter paper, reference chart | – | Later stages (enclosure, imaging) |

## 3. Wiring / connections

![Wiring diagram](CHROMAVERDICT/docs/wiring_diagram.svg)

| ESP32 pin | BH1750 | DHT11 | Wire colour in diagram |
|-----------|--------|-------|-------------------------|
| **3V3** | VCC | + (VCC) | red |
| **GND** | GND | − (GND) | black |
| **D21** | SDA | – | blue |
| **D22** | SCL | – | orange |
| **D4**  | – | S / OUT (DATA) | green |

**Step-by-step on a breadboard (USB unplugged while wiring):**
1. The ESP32 is wider than most breadboards, so keep it **off** the breadboard. Use **male-to-female**
   wires, with the female end pushed onto the ESP32 pin.
2. ESP32 **3V3** → breadboard **red (+) rail**, and ESP32 **GND** → **blue (−) rail**.
3. Put the BH1750 into the breadboard, each of its 5 pins in its own row (VCC, GND, SCL, SDA, ADDR).
   - Male-to-male wires: + rail → **VCC** row, − rail → **GND** row.
   - Wire from ESP32 **D22** → **SCL** row, and from ESP32 **D21** → **SDA** row.
   - Leave **ADDR** empty (address 0x23).
4. DHT11 (female ends onto its 3 pins): **+** → red rail, **−** → blue rail.
   - Its **S/OUT** wire goes into an empty row. A second wire goes from the same row to ESP32 **D4**.
5. Check everything: sensor power must be **3.3 V (3V3), never VIN/5 V**, and no wire may join + and −.
6. Plug in the USB. The red LEDs on the ESP32 and the DHT11 light up.

> Breadboard tip: holes **a–e** in one row are connected, and so are **f–j**. The centre gap separates them.
> Two wires in the same row (same side of the gap) are connected.

## 4. Software setup (one time)
1. Install **Arduino IDE 2.x** from arduino.cc.
2. **Add ESP32 support:**
   - *File → Preferences → Additional boards manager URLs*: add
     `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
   - *Tools → Board → Boards Manager* → search **esp32** → install **esp32 by Espressif Systems**.
3. **Install the libraries** (*Tools → Manage Libraries*):
   - **BH1750** by Christopher Laws
   - **DHT sensor library** by Adafruit (also install **Adafruit Unified Sensor** when asked)
4. **USB driver:** Windows 10/11 usually installs the CH9102/CH343 driver automatically. The board
   appears as *USB-Enhanced-SERIAL CH9102 (COMx)*.

## 5. How to run
1. Connect the ESP32 with the USB cable.
2. In Arduino IDE: **File → Open** →
   `CHROMAVERDICT/firmware/stage1_sensor_test/CHROMAVERDICT_Stage1_Sensor_Test/CHROMAVERDICT_Stage1_Sensor_Test.ino`
3. **Tools → Board → esp32 → ESP32 Dev Module**
4. **Tools → Port → COMx**, the USB one. On the development laptop this is **COM5**; Bluetooth ports
   such as COM4/COM6 are not the ESP32.
5. Click **Upload** (→). If it stays on *Connecting…*, hold the **BOOT** button until writing starts.
6. Open the **Serial Monitor**: the magnifier icon (top right) or **Ctrl + Shift + M**.
7. Set the speed to **115200 baud**. A new report appears every 2 seconds.
8. Press **EN/RST** on the ESP32 to restart and see the start-up messages and the limits table.

> Close the Serial Monitor before uploading again. Only one program can use the COM port at a time.

## 6. Reading the output
```
==========================================================================
 CHROMAVERDICT - MEASUREMENT #31        uptime 61s
==========================================================================
 SENSOR        VALUE            MIN      MAX       STATUS
--------------------------------------------------------------------------
 Light           378.4 lux *     300.0   1500.0    WARN-LOW
 Temperature      28.3 C          18.0     32.0    OK
 Humidity         77.8 %RH        30.0     70.0    ALERT-HIGH
 * = simulation mode
--------------------------------------------------------------------------
 ALERTS (1):
   [!] HUMIDITY TOO HIGH - test strips may absorb moisture
       77.8 %RH is above the maximum limit of 70.0 %RH
       Action: Ventilate the room, keep strips sealed, test in a drier place
 WARNINGS (1):
   [~] Light approaching MINIMUM limit: 378.4 lux (limit 300.0 lux)
       Tip: Switch on the enclosure LEDs or move to a brighter place
--------------------------------------------------------------------------
 OVERALL STATUS : NOT SUITABLE
                  One or more limits exceeded - fix alerts before testing
 Summary        : 1 alert(s), 1 warning(s) | data: 2 real, 0 held, 1 simulated, 0 missing
==========================================================================
```
| Column | Meaning |
|--------|---------|
| VALUE | Current reading (light is smoothed over the last 5 samples). `*` = simulation mode, `^` = last good value held during a short sensor dropout |
| MIN / MAX | The limits for this channel |
| STATUS | `OK`, `WARN-LOW/HIGH`, `ALERT-LOW/HIGH`, or `NO DATA` |

Event lines are printed when something changes:
```
>>> [ALERT RAISED]  ROOM TEMPERATURE TOO HIGH (28.7 C)
>>> [WARNING]       Light approaching MINIMUM limit (398.5 lux)
>>> [CLEARED]       Temperature back within limits (28.7 C)
```

## 7. Commands
Type a command in the Serial Monitor message box and press **Enter** (line ending: *New Line*).

| Command | Action |
|---------|--------|
| `t` | Detailed table (default) |
| `c` | CSV output: copy and paste into Excel |
| `j` | JSON output: one line per measurement |
| `l` | Show the current limits |
| `set <light\|temp\|hum> <min\|max\|band> <value>` | Change a limit, e.g. `set temp max 30` |
| `reset` | Restore the default limits |
| `s` | System status: sensors, alert count, uptime, free memory |
| `r` | Re-detect the BH1750 (sensor mode only) |
| `h` | Help |

Limits changed with `set` stay until the ESP32 restarts. To change them permanently, edit
`DEFAULT_LIMITS` near the top of the `.ino` file.

## 8. Limits, alerts and overall status

### Default limits (proposed for pH strips indoors; adjust after experiments)
| Channel | Min | Max | Warning band | Alert below min | Alert above max |
|---------|-----|-----|--------------|-----------------|-----------------|
| Light | 300 lux | 1500 lux | 100 lux | LOW BRIGHTNESS – test area is too dark | HIGH BRIGHTNESS – glare / over-exposure risk |
| Temperature | 18 °C | 32 °C | 2 °C | ROOM TEMPERATURE TOO LOW | ROOM TEMPERATURE TOO HIGH |
| Humidity | 30 %RH | 70 %RH | 5 %RH | HUMIDITY TOO LOW – air is too dry | HUMIDITY TOO HIGH – test strips may absorb moisture |

### Status of each channel
```
 ALERT-LOW | WARN-LOW |          OK          | WARN-HIGH | ALERT-HIGH
-----------min------min+band------------max-band-------max----------->
```
An alert clears only once the value is half a warning band back inside the limit (hysteresis).

### Overall status
| Overall status | Condition | Meaning |
|----------------|-----------|---------|
| **OPTIMAL** | No alerts, no warnings, all data `REAL` | Ready to read the test strip |
| **SUITABLE (DEMO)** | Within limits, some data `SIM`/`HOLD` | OK for demonstration |
| **CAUTION** | At least one warning | Result may be less reliable |
| **NOT SUITABLE** | At least one alert or missing channel | Fix the alerts before testing |

### Status LED (on-board blue LED, GPIO 2)
| LED | Meaning |
|-----|---------|
| Off | All OK |
| Slow blink (1 s) | Warning |
| Fast blink (0.2 s) | Alert |

## 9. Light channel: sensor or simulation mode
The light channel has two modes, selected in the `Config` section of the `.ino` file:

```cpp
constexpr bool LIGHT_SIMULATION_ONLY = true;   // true = simulation mode, false = BH1750 sensor
```

| Mode | Setting | Behaviour |
|------|---------|-----------|
| **Simulation mode** (current) | `true` | Realistic indoor light values: about 420 lux, slow ±60 lux drift, small random noise. Marked `*` in the table. The I²C bus is not used. |
| **Sensor mode** | `false` | Reads the BH1750 over I²C (address 0x23/0x5C). If it stops responding, the monitor falls back to simulated values and keeps retrying every 10 s. |

Simulation mode lets the alert logic, limits and overall status be developed and demonstrated
end-to-end independently of the light hardware. Simulated values are marked `*`, labelled `SIM`
in the CSV/JSON output, and counted as *simulated* in the summary line.

## 9a. Cloud dashboard (Supabase + Vercel)

**Live site:** https://chromaverdict-seven.vercel.app

![Dashboard overview](CHROMAVERDICT/docs/dashboard_overview.jpg)
![History and alerts](CHROMAVERDICT/docs/dashboard_history_alerts.jpg)

```
ESP32 ──USB──▶ bridge.py ──HTTPS (device token)──▶ Supabase (PostgreSQL + Realtime) ──▶ Dashboard (Vercel)
```

| Part | Folder | What it does |
|------|--------|--------------|
| Database | `CHROMAVERDICT/database/schema.sql` | Tables `devices` and `readings`, Row Level Security, secure `ingest_reading()` function, `readings_series()` for charts, Realtime |
| Bridge | `CHROMAVERDICT/bridge/bridge.py` | Reads the ESP32 JSON output over USB and uploads a reading every 4 s; offline queue, auto-reconnect |
| Website | `CHROMAVERDICT/web/` | React + Vite dashboard: animated gauges with limit zones, overall status, alerts with actions, history charts (15 min – 24 h), latest readings, CSV export |

**Security design**
- The website and the bridge use only the **publishable** key. The secret key isn't used anywhere.
- Anyone can **read** readings. Nobody can write to the tables directly.
- New readings are accepted only through `ingest_reading()`, which checks a per-device token.
  The database stores only the token's SHA-256 hash; the token itself lives in `bridge/.env`, which is
  never committed.
- Impossible values (for example humidity > 100 %) are rejected, and each device can send at most one reading per second.

### One-time setup
1. **Database:** Supabase dashboard → **SQL Editor** → New query → paste `CHROMAVERDICT/database/schema.sql` → **Run**.
2. **Bridge settings:** copy `CHROMAVERDICT/bridge/.env.example` to `.env` and fill in the values.
   On the development laptop this file already exists.
3. **Python library:**
   ```powershell
   python -m pip install -r CHROMAVERDICT/bridge/requirements.txt
   ```

### Run it
1. Plug in the ESP32 and **close the Arduino Serial Monitor** (only one program can use the COM port).
2. Start the bridge:
   ```powershell
   python CHROMAVERDICT/bridge/bridge.py
   ```
   Every 4 s it prints a line like:
   `light 431 lux* | temp 28.4 C | hum 76.7 % | NOT SUITABLE [sent #12]`
3. Open the dashboard. It updates instantly through Supabase Realtime.

Test without uploading: `python CHROMAVERDICT/bridge/bridge.py --dry-run`.

### Website development
```powershell
cd CHROMAVERDICT/web
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
```
Settings live in `src/config.js`, and can be overridden with `VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY` and `VITE_DEVICE_ID`.

## 9b. Mobile app, analysis pipeline and sample data

| Part | Folder | What it does |
|------|--------|--------------|
| Mobile app | `CHROMAVERDICT/mobile/` | Expo (React Native) app: sign in, live readings, new test session, camera capture, analysis, signed evidence report, history |
| Analysis pipeline | `CHROMAVERDICT/pipeline/` | FastAPI + OpenCV: strip detection, 5 image-quality checks, colour features, CIEDE2000 match to the pH chart, signed PDF report |
| Database migrations | `CHROMAVERDICT/supabase/` | `setup_all.sql` = schema + test sessions + evidence/verification in one file; `verify-report` edge function |
| Sample data | `CHROMAVERDICT/docs/CHROMAVERDICT_Sample_Data.xlsx` | Readings with statuses/alerts, strip tests with results, summary and charts |

Setup steps: [CHROMAVERDICT/docs/MOBILE_APP_SETUP.md](CHROMAVERDICT/docs/MOBILE_APP_SETUP.md).

## 10. Troubleshooting
| Problem | Fix |
|---------|-----|
| No COM port appears | Use a USB **data** cable (some are charge-only); try another USB port |
| Upload stuck at *Connecting…* | Hold the **BOOT** button until writing starts |
| *Port busy* on upload | Close the Serial Monitor or any other program using the port |
| Garbled characters | Set the Serial Monitor to **115200 baud** |
| Temperature/humidity `NO DATA` | Check DHT11: + → 3V3, − → GND, S → D4; its red LED should be on |
| Light `NO DATA` in sensor mode | Check BH1750: VCC → 3V3, GND → GND, SDA → D21, SCL → D22, then type `r` |
| Commands do nothing | Set the line ending (next to the baud rate) to **New Line** |

A small helper sketch, `CHROMAVERDICT/firmware/pin_diagnostic`, prints which ESP32 pins have a
powered sensor connected. It's useful for checking wiring.

## 11. Project structure
```
CHROMAVERDICT/
├── docs/
│   ├── serial_monitor_output.jpg      # screenshot of the live output
│   └── wiring_diagram.svg             # connection diagram
└── firmware/
    ├── pin_diagnostic/                # wiring check helper
    │   └── pin_diagnostic.ino
    └── stage1_sensor_test/
        ├── README.md
        └── CHROMAVERDICT_Stage1_Sensor_Test/
            ├── CHROMAVERDICT_Stage1_Sensor_Test.ino   # main firmware
            └── Types.h                                # shared data types
```

**Firmware design (main parts):**
| Part | Responsibility |
|------|----------------|
| `Config` | Pins, timing, simulation settings |
| `DEFAULT_LIMITS` | Min/max limits, warning bands, alert texts and actions |
| `LightSensor` | BH1750 detection, reading, failure counting, re-detection |
| `ClimateSensor` | DHT11 reading with HOLD on short dropouts |
| `EnvironmentSimulator` | Realistic simulated values for simulation mode |
| `MovingAverage<5>` | Smoothing of the light readings |
| `classify()` / `evaluate()` | Per-channel level and overall status |
| `reportTransitions()` | Alert raised / warning / cleared event lines |
| `printTable()` / `printCsv()` / `printJson()` | Output formats |
| `handleSerialInput()` | Line-based command interpreter |
| `updateStatusLed()` | LED blink pattern |

## 12. Roadmap
- [x] Stage 1 – Environment monitor: sensors, limits, alerts, overall status
- [ ] Stage 2 – LED lighting + enclosure (white LEDs, diffuser, matte tray)
- [ ] Stage 3 – BLE link from ESP32 to the smartphone app (JSON format is already in place)
- [ ] Stage 4 – Smartphone capture + colour analysis of the pH strip against the reference chart
- [ ] Stage 5 – Result history and reliability verdict in the app
