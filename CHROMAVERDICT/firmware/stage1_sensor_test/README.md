# CHROMAVERDICT – Stage 1 firmware

ESP32 environment monitor: light, temperature and humidity, with min/max limits, alerts and an
overall test-condition status.

**Full manual (wiring, setup, how to run, commands, limits):** see the
[main README](../../../README.md).

## Quick start
1. Open `CHROMAVERDICT_Stage1_Sensor_Test/CHROMAVERDICT_Stage1_Sensor_Test.ino` in Arduino IDE.
2. Select **Tools → Board → esp32 → ESP32 Dev Module** and **Tools → Port → COMx** (USB).
3. Click **Upload**.
4. Open the Serial Monitor (**Ctrl + Shift + M**) at **115200 baud**.

| ESP32 | BH1750 | DHT11 |
|-------|--------|-------|
| 3V3 | VCC | + |
| GND | GND | − |
| D21 | SDA | – |
| D22 | SCL | – |
| D4 | – | S / OUT |

Libraries: **BH1750** (Christopher Laws), **DHT sensor library** (Adafruit) + **Adafruit Unified Sensor**.

Light channel mode: `LIGHT_SIMULATION_ONLY` in `Config` (`true` = simulation mode, `false` = BH1750).
