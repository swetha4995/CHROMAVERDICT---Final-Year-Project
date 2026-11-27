# CHROMAVERDICT – Test Environment Monitor (v5)

The ESP32 measures **light**, **temperature** and **humidity**, compares each one with its own
**minimum and maximum limit**, raises alerts, gives suggestions, and shows one overall
**STATUS** that tells you whether conditions are right to test a pH strip.

Only **real sensor readings** are used. If a sensor isn't connected, the monitor says
**NOT CONNECTED** and suggests how to fix the wiring. Values are never made up.

---

## Files
Folder: `CHROMAVERDICT\firmware\stage1_sensor_test\CHROMAVERDICT_Stage1_Sensor_Test\`

| File | Purpose |
|------|---------|
| `CHROMAVERDICT_Stage1_Sensor_Test.ino` | Main program: sensors, limits, alerts, suggestions, status, Serial, Wi-Fi |
| `Types.h` | Shared data types |
| `WebPage.h` | Dashboard web page served by the ESP32 |

Keep all three files in this folder. Arduino IDE opens them together as tabs.

---

## How to run
1. **Plug in** the ESP32 with the USB data cable.
2. **Open Arduino IDE** and go to **File → Open**. Open `CHROMAVERDICT_Stage1_Sensor_Test.ino`.
3. **Check the board and port** in the top bar: **ESP32 Dev Module** on **COM5**.
   If they're wrong, set **Tools → Board → esp32 → ESP32 Dev Module** and **Tools → Port → COM5**.
4. Click **Upload (→)**. You only need to do this when the code has changed.
   - If it gets stuck at "Connecting…", hold the **BOOT** button.
   - If it says "port busy", close the Serial Monitor first.
5. Open the **Serial Monitor** with **Ctrl + Shift + M** and set the speed to **115200 baud**.
6. **Optional, on a phone:** connect to the Wi-Fi **`CHROMAVERDICT`** (password **`chroma2026`**),
   then open **http://192.168.4.1**. If the phone says "no internet", choose "stay connected".

---

## What you see (actual output)
```
======================================================================
 CHROMAVERDICT   Reading #3   00:00:05
======================================================================
 Light            --- lux   NOT CONNECTED -        (limit 300 - 1500)
 Temperature     28.0 C     OK            -        (limit 18 - 32)
 Humidity        77.5 %RH   TOO HIGH      -        (limit 30 - 70)
----------------------------------------------------------------------
 STATUS : NOT READY
          Fix the alerts below before testing
 ALERTS :
   ! LIGHT SENSOR NOT CONNECTED
   ! HUMIDITY TOO HIGH - test strips may absorb moisture
     77.5 %RH is above the maximum 70.0 %RH
 SUGGESTIONS :
   1. Check BH1750 wiring: VCC->3V3, GND->GND, SDA->D21, SCL->D22, then type r
   2. Ventilate the room, keep strips sealed, test in a drier place
======================================================================
```
The trend column shows `-` for the first 20 seconds, then `RISING`, `FALLING` or `STABLE`.

---

## Limits (separate minimum and maximum)
| Sensor | Min | Max | Caution band | Below min | Above max |
|--------|-----|-----|--------------|-----------|-----------|
| Light | 300 lux | 1500 lux | 100 | LOW BRIGHTNESS | HIGH BRIGHTNESS |
| Temperature | 18 °C | 32 °C | 2 | ROOM TEMPERATURE TOO LOW | ROOM TEMPERATURE TOO HIGH |
| Humidity | 30 %RH | 70 %RH | 5 | HUMIDITY TOO LOW | HUMIDITY TOO HIGH |

These are proposed defaults for testing pH strips indoors. Confirm them with your own experiments.

**Sensor levels:** `OK`, `NEAR MIN` / `NEAR MAX` (inside the limit but within the caution band),
`TOO LOW` / `TOO HIGH` (alert), and `NOT CONNECTED` (alert).

## Overall status
| Status | Meaning | Blue LED on the ESP32 |
|--------|---------|-----------------------|
| **READY** | All within limits and stable for 30 s. Test the strip now | Solid on |
| **CAUTION** | Stable, but a value is close to a limit | Slow blink |
| **WAIT** | Within limits, still settling | Slow blink |
| **NOT READY** | An alert is active or a sensor is missing | Fast blink |

Event lines such as `>>> ALERT`, `>>> CAUTION` and `>>> CLEARED` are printed only when something changes.

## Commands (type in the Serial Monitor and press Enter)
| Command | Action |
|---------|--------|
| `l` | Show the limits |
| `set temp max 30` | Change a limit. Format: `set <light\|temp\|hum> <min\|max\|band> <value>`. **Saved: it survives a restart** |
| `reset` | Restore the default limits |
| `s` | System status: sensors connected, Wi-Fi, alert count, last restart reason |
| `r` | Try to reconnect the light sensor now |
| `h` | Help |

The dashboard has the same limit controls.

---

## Production features
- **Real data only.** Missing sensors are reported, never faked.
- **Plausibility checks.** Readings outside the sensor's physical range are treated as errors
  (DHT11: 0–50 °C, 5–95 %RH).
- **Auto-reconnect.** The light sensor is retried every 10 s, so you can plug it in without restarting.
- **Dropout tolerance.** A single missed DHT11 reading reuses the previous value. Three misses in a
  row are reported as NOT CONNECTED.
- **Light smoothing.** A 5-sample moving average removes flicker.
- **Hysteresis.** Alerts don't flicker on and off right at a limit.
- **Limits saved in flash.** They survive a power cut or restart.
- **Watchdog.** The board restarts itself if the program ever hangs (10 s). The restart reason is
  shown with `s`.
- **Non-blocking loop.** Serial commands and the dashboard stay responsive while measuring.

## Wiring
| ESP32 pin | BH1750 | DHT11 |
|-----------|--------|-------|
| 3V3 | VCC | + |
| GND | GND | − |
| D21 | SDA | – |
| D22 | SCL | – |
| D4 | – | S / OUT |

Leave the BH1750 `ADDR` pin unconnected. Use **3V3, never VIN/5V**.

## Libraries (Arduino Library Manager)
- **BH1750** by Christopher Laws
- **DHT sensor library** by Adafruit, plus **Adafruit Unified Sensor**
- Board package: **esp32 by Espressif Systems**

## Troubleshooting
| Problem | Fix |
|---------|-----|
| Light shows NOT CONNECTED | Check the 4 BH1750 wires (see the suggestion line), then type `r` |
| Temperature/Humidity NOT CONNECTED | Check the DHT11 wires: + to 3V3, − to GND, S to D4 |
| No COM port | The cable is charge-only; use a data cable |
| Upload "port busy" | Close the Serial Monitor, then upload |
| Garbled text | Set the Serial Monitor to 115200 baud |
| Dashboard won't open | Make sure the phone is connected to the `CHROMAVERDICT` Wi-Fi and use `http://`, not `https://` |
