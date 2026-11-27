# CHROMAVERDICT – IoT-Assisted Test Strip Analysis

**CHROMAVERDICT-IoT: an IoT-assisted smartphone framework for reliable test-strip analysis.**
Final Year Project, Department of Computer Science and Engineering (IoT).

Lighting, temperature and humidity can change how a colorimetric test strip (for example a
pH 1–14 strip) looks, which can lead to a wrong reading. CHROMAVERDICT monitors these conditions
with an ESP32 and sensors, checks them against limits, and tells you whether the conditions are
right for reading the strip. The smartphone image analysis is a later stage of the project.

> **Current stage: Stage 1 – Test Environment Monitor (complete).**
> Measures light, temperature and humidity, raises alerts, gives suggestions, and shows one
> overall status. Results appear in the Arduino Serial Monitor and on a phone dashboard over Wi-Fi.

---

## Contents
1. [Features](#1-features)
2. [Hardware](#2-hardware)
3. [Wiring / connections](#3-wiring--connections)
4. [Software setup (one time)](#4-software-setup-one-time)
5. [How to run](#5-how-to-run)
6. [Reading the output](#6-reading-the-output)
7. [Phone dashboard](#7-phone-dashboard)
8. [Commands](#8-commands)
9. [Limits and status logic](#9-limits-and-status-logic)
10. [Troubleshooting](#10-troubleshooting)
11. [Project structure](#11-project-structure)
12. [Roadmap](#12-roadmap)

---

## 1. Features
- **Real sensor data only.** If a sensor is missing, it's shown as **NOT CONNECTED**, never faked.
- **Separate minimum and maximum limits** for light, temperature and humidity.
- **Alerts** such as *LOW BRIGHTNESS*, *ROOM TEMPERATURE TOO HIGH* and *HUMIDITY TOO HIGH*.
- **Suggestions** telling the user what to do for each problem.
- **One overall status:** **READY / CAUTION / WAIT / NOT READY**.
- **Trend** for each sensor (rising / falling / stable), and a 30-second stability check before READY.
- **Wi-Fi phone dashboard** with live values, 2-minute charts, alerts, suggestions and a limit editor.
- **Production features:** limits saved in flash, watchdog auto-restart, sensor auto-reconnect,
  plausibility checks, alert hysteresis, and a status LED.

---

## 2. Hardware
| Qty | Component | Used for |
|-----|-----------|----------|
| 1 | ESP32-WROOM-32 DevKit V1 (USB-C) | Main controller and Wi-Fi |
| 1 | BH1750 (GY-302) light sensor | Light intensity (lux) |
| 1 | DHT11 temperature & humidity module (3-pin) | Temperature (°C) and humidity (%RH) |
| 1 | Breadboard (400 or 830 points) | Connections |
| – | Jumper wires (male-to-male, male-to-female) | Connections |
| 1 | USB **data** cable | Power and programming |
| 1 pack | pH 1–14 colorimetric test strips | Test samples (later stages) |
| 4 + 4 | 5 mm white LEDs + 100 Ω resistors | Enclosure lighting (later stage) |
| 1 | Small black box, matte black chart paper, butter paper | Enclosure, matte tray, LED diffuser (later stage) |
| 1 | Colour printout of the reference chart | Colour reference (later stage) |

> The BH1750 header pins **must be soldered**. Pins that are only pushed through the holes don't
> make reliable contact.

---

## 3. Wiring / connections

![Wiring diagram](CHROMAVERDICT/docs/wiring_diagram.svg)

| ESP32 pin | BH1750 | DHT11 | Wire |
|-----------|--------|-------|------|
| **3V3** | VCC | + (VCC) | Power – **3.3 V only, never VIN/5 V** |
| **GND** | GND | − (GND) | Ground |
| **D21** | SDA | – | I²C data |
| **D22** | SCL | – | I²C clock |
| **D4** | – | S / OUT | DHT11 data |
| – | ADDR → leave unconnected | – | BH1750 address 0x23 |

### Step-by-step on the breadboard (USB unplugged)
1. **Power rails.** With male-to-female wires, connect ESP32 **3V3** to the breadboard **red (+)
   rail** and ESP32 **GND** to the **blue (−) rail**.
   The ESP32 is too wide to sit on the breadboard and still leave space for wires, so connect
   to its pins directly with the female ends.
2. **BH1750.** Push it into the breadboard so its 5 pins are in 5 different rows.
   - VCC row → red (+) rail
   - GND row → blue (−) rail
   - SDA row → ESP32 **D21**
   - SCL row → ESP32 **D22**
   - ADDR → nothing
3. **DHT11.** With male-to-female wires: **+** → red rail, **−** → blue rail, **S/OUT** → ESP32 **D4**.
   If you don't have a female-to-female wire, take two male-to-female wires and join them in
   the same breadboard row.
4. **Check before powering on.**
   - No wire goes from 3V3 to GND.
   - Both sensors are on the **same half** of the rails. Some 830-point boards have a break in
     the middle of each rail.
5. **Plug in the USB.** The ESP32 red LED and the DHT11 LED should light up.

> Two wires in the same short row (columns a–e, or f–j) are connected. Columns a–e and f–j
> are **not** connected across the middle gap.

---

## 4. Software setup (one time)
1. Install **Arduino IDE 2.x** from <https://www.arduino.cc/en/software>.
2. **Add ESP32 support.**
   - Go to **File → Preferences → Additional boards manager URLs** and add
     `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
   - Then go to **Tools → Board → Boards Manager**, search **esp32**, and install
     **esp32 by Espressif Systems**.
3. **Install the libraries.** Go to **Tools → Manage Libraries…** and install:
   - **BH1750** by Christopher Laws
   - **DHT sensor library** by Adafruit (accept **Adafruit Unified Sensor** when asked)
4. **Download this project.** Use **Code → Download ZIP** on GitHub and unzip it, or run:
   ```
   git clone https://github.com/swetha4995/CHROMAVERDICT---Final-Year-Project.git
   ```

---

## 5. How to run
1. Connect the ESP32 to the laptop with the USB **data** cable.
2. In Arduino IDE, go to **File → Open** and open:
   `CHROMAVERDICT/firmware/stage1_sensor_test/CHROMAVERDICT_Stage1_Sensor_Test/CHROMAVERDICT_Stage1_Sensor_Test.ino`
   Three tabs open: the `.ino`, `Types.h` and `WebPage.h`.
3. Select **Tools → Board → esp32 → ESP32 Dev Module**.
4. Select **Tools → Port → COMx**, the USB one (for example COM5), not a Bluetooth port.
5. Click **Upload (→)** and wait for *"Hard resetting via RTS pin"*.
   If it gets stuck at *Connecting…*, hold the **BOOT** button on the ESP32.
6. Open the **Serial Monitor** (magnifier icon or **Ctrl + Shift + M**) and set **115200 baud**.
7. A report appears every 2 seconds. Press the **EN/RST** button to restart.

---

## 6. Reading the output

![Serial Monitor output](CHROMAVERDICT/docs/serial_monitor_output.jpg)

```
======================================================================
 CHROMAVERDICT   Reading #67   00:02:13
======================================================================
 Light            --- lux   NOT CONNECTED -        (limit 300 - 1500)
 Temperature     28.0 C     OK            STABLE   (limit 18 - 32)
 Humidity        77.8 %RH   TOO HIGH      STABLE   (limit 30 - 70)
----------------------------------------------------------------------
 STATUS : NOT READY
          Fix the alerts below before testing
 ALERTS :
   ! LIGHT SENSOR NOT CONNECTED
   ! HUMIDITY TOO HIGH - test strips may absorb moisture
     77.8 %RH is above the maximum 70.0 %RH
 SUGGESTIONS :
   1. Check BH1750 wiring: VCC->3V3, GND->GND, SDA->D21, SCL->D22, then type r
   2. Ventilate the room, keep strips sealed, test in a drier place
======================================================================
```

| Part | Meaning |
|------|---------|
| Sensor rows | Value, level (OK / NEAR MIN / NEAR MAX / TOO LOW / TOO HIGH / NOT CONNECTED), trend, limits |
| **STATUS** | One overall answer: can I test the strip now? |
| **ALERTS** | What is wrong, with the actual value against the limit |
| **SUGGESTIONS** | What to do, in order of importance |
| `>>> ALERT` / `>>> CAUTION` / `>>> CLEARED` | Event lines, printed only when something changes |

The trend shows `-` for the first 20 seconds, while the first readings are collected.

---

## 7. Phone dashboard
1. On your phone, connect to the Wi-Fi **`CHROMAVERDICT`**, password **`chroma2026`**.
   If the phone says *"no internet"*, choose **stay connected**. No internet is needed.
2. Open **http://192.168.4.1** in the browser.
3. The page shows:
   - the status banner,
   - a live card for each sensor with a 2-minute chart and the limit lines,
   - alerts and suggestions,
   - a form to change and save limits.

| API | Purpose |
|-----|---------|
| `GET /api/data` | Live JSON (values, levels, trend, history, alerts, suggestions, status) |
| `GET /api/set?sensor=temp&field=max&value=30` | Change a limit (saved) |
| `GET /api/reset` | Restore the default limits |

---

## 8. Commands
Type these in the Serial Monitor message box and press **Enter**:

| Command | Action |
|---------|--------|
| `l` | Show the current limits |
| `set temp max 30` | Change a limit. Format: `set <light\|temp\|hum> <min\|max\|band> <value>`. **Saved in flash** |
| `reset` | Restore the default limits |
| `s` | System status: sensors connected, Wi-Fi, alert count, last restart reason, memory |
| `r` | Reconnect the light sensor now |
| `h` | Help |

---

## 9. Limits and status logic

### Default limits (proposed for testing pH strips indoors; validate experimentally)
| Sensor | Min | Max | Caution band | Alert below min | Alert above max |
|--------|-----|-----|--------------|-----------------|-----------------|
| Light | 300 lux | 1500 lux | 100 lux | LOW BRIGHTNESS | HIGH BRIGHTNESS |
| Temperature | 18 °C | 32 °C | 2 °C | ROOM TEMPERATURE TOO LOW | ROOM TEMPERATURE TOO HIGH |
| Humidity | 30 %RH | 70 %RH | 5 %RH | HUMIDITY TOO LOW | HUMIDITY TOO HIGH |

```
 TOO LOW | NEAR MIN |            OK            | NEAR MAX | TOO HIGH
--------min------min+band-----------------max-band-------max--------->
```

### Overall status
| Status | Rule | Blue LED (GPIO 2) |
|--------|------|-------------------|
| **READY** | No alerts, no cautions, all sensors stable for 30 s | Solid on |
| **CAUTION** | Stable, but a value is within the caution band of a limit | Slow blink |
| **WAIT** | Within limits, readings still changing | Slow blink |
| **NOT READY** | Any value beyond a limit, or a sensor not connected | Fast blink |

### Reliability details
- **Hysteresis:** an alert only clears when the value is half a caution band back inside the limit,
  so it doesn't flicker.
- **Trend:** compares the average of the last 5 readings with the 5 before them. The thresholds
  are 8 % for light, 0.3 °C for temperature and 1.5 %RH for humidity.
- **Plausibility:** DHT11 readings outside 0–50 °C or 5–95 %RH are rejected as sensor errors.
- **Dropouts:** a single missed DHT11 read reuses the previous value. Three misses in a row
  are reported as NOT CONNECTED.
- **Light smoothing:** a 5-sample moving average.
- **Auto-reconnect:** the light sensor is retried every 10 s.
- **Watchdog:** the board restarts automatically if the program hangs for 10 s. The reason is
  shown with `s`.

---

## 10. Troubleshooting
| Problem | Fix |
|---------|-----|
| Light shows **NOT CONNECTED** | Check that the BH1750 pins are soldered and the 4 wires go to VCC→3V3, GND→GND, SDA→D21, SCL→D22. Then type `r` |
| Temperature/Humidity **NOT CONNECTED** | Check the DHT11 wires: + → 3V3, − → GND, S → D4. Some modules use a different pin order, so read the labels |
| No COM port in Arduino IDE | Use a USB **data** cable; charge-only cables don't work |
| Upload fails with *port busy* | Close the Serial Monitor, then upload again |
| Upload stuck at *Connecting…* | Hold the **BOOT** button until writing starts |
| Strange characters in the Serial Monitor | Set the speed to **115200 baud** |
| Dashboard doesn't open | The phone must be on the `CHROMAVERDICT` Wi-Fi; use `http://192.168.4.1`, not https |
| ESP32 keeps disconnecting | Check for a short between 3V3 and GND on the breadboard |

---

## 11. Project structure
```
.
├── README.md                          ← this manual
└── CHROMAVERDICT/
    ├── docs/
    │   ├── wiring_diagram.svg         ← connection diagram
    │   └── serial_monitor_output.jpg  ← example output
    └── firmware/
        ├── stage1_sensor_test/
        │   ├── README.md              ← firmware notes
        │   └── CHROMAVERDICT_Stage1_Sensor_Test/
        │       ├── CHROMAVERDICT_Stage1_Sensor_Test.ino  ← main program
        │       ├── Types.h            ← shared data types
        │       └── WebPage.h          ← phone dashboard page
        └── pin_diagnostic/
            └── pin_diagnostic.ino     ← wiring test: shows which ESP32 pins see a sensor
```

---

## 12. Roadmap
- [x] **Stage 1** – Environment monitor: light, temperature, humidity, limits, alerts, status, dashboard
- [ ] **Stage 2** – Controlled lighting: 4 white LEDs + diffuser inside the black enclosure
- [ ] **Stage 3** – Image capture and colour analysis of the pH strip against the reference chart
- [ ] **Stage 4** – Classification model and mobile app, using the environment status from Stage 1
