/*
 * ============================================================================
 *  CHROMAVERDICT - Stage 1 Environmental Monitor (v3: thresholds + alerts)
 * ============================================================================
 *  Board   : ESP32-WROOM-32 DevKit V1   (Arduino IDE board: "ESP32 Dev Module")
 *  Sensors : BH1750 light sensor  -> I2C  SDA = GPIO 21, SCL = GPIO 22
 *            DHT11  temp/humidity -> 1-wire DATA = GPIO 4
 *  Alert   : on-board blue LED (GPIO 2) - fast blink = ALERT, slow blink = WARNING
 *  NOTE    : LIGHT_SIMULATION_ONLY = true -> light values are SIMULATED (tagged SIM);
 *            temperature and humidity are REAL DHT11 readings.
 *  Serial  : 115200 baud
 *
 *  Every 2 s the monitor:
 *   1. reads light, temperature and humidity (REAL / HOLD / SIM tagged)
 *   2. compares each value with its own MINIMUM and MAXIMUM limit
 *   3. raises alerts such as "ROOM TEMPERATURE TOO HIGH" or "LOW BRIGHTNESS"
 *   4. prints a detailed report and the OVERALL STATUS of the test conditions
 *
 *  Levels per sensor:
 *     ALERT-LOW  < min  <=  WARN-LOW  < min+band  <=  OK  <=  max-band < WARN-HIGH <= max < ALERT-HIGH
 *  Alerts use hysteresis (half a band) so they do not flicker at the limit.
 *
 *  Serial Monitor commands (type, then press Enter):
 *     t / c / j          table / CSV / JSON output
 *     l                  show current limits
 *     set <sensor> <min|max|band> <value>   e.g.  set temp max 30
 *                        sensors: light, temp, hum
 *     reset              restore default limits
 *     s                  sensor status       r   rescan BH1750
 *     h                  help
 * ============================================================================
 */

#include <Wire.h>
#include <math.h>
#include <BH1750.h>   // "BH1750" by Christopher Laws
#include <DHT.h>      // "DHT sensor library" by Adafruit
#include "esp_log.h"
#include "esp_random.h"
#include "Types.h"

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
namespace Config {
constexpr int      I2C_SDA_PIN         = 21;
constexpr int      I2C_SCL_PIN         = 22;
constexpr int      DHT_PIN             = 4;
constexpr uint8_t  DHT_TYPE            = DHT11;
constexpr int      STATUS_LED_PIN      = 2;      // on-board blue LED

constexpr uint32_t SAMPLE_INTERVAL_MS  = 2000;   // DHT11 needs >= 1 s
constexpr uint32_t SENSOR_RETRY_MS     = 10000;  // re-detect missing BH1750
constexpr uint8_t  MAX_FAILS           = 3;      // failures before "lost"
constexpr bool     SIMULATION_FALLBACK = true;   // false = no simulated data

// Light sensor mode:
//   true  = always use SIMULATED light values (tagged SIM). Use this while the
//           BH1750 is not connected; the I2C bus is not touched at all.
//   false = read the real BH1750; fall back to SIM only if it stops responding.
constexpr bool     LIGHT_SIMULATION_ONLY = true;
}  // namespace Config

constexpr uint8_t IDX_LIGHT = 0, IDX_TEMP = 1, IDX_HUM = 2;

// ---------------------------------------------------------------------------
// THRESHOLDS - separate minimum and maximum for every sensor.
// Proposed defaults for reading pH test strips indoors; validate them with
// your own experiments and change here or at runtime with "set ...".
// ---------------------------------------------------------------------------
const SensorLimit DEFAULT_LIMITS[SENSOR_COUNT] = {
  { "Light", "lux", 300.0f, 1500.0f, 100.0f,
    "LOW BRIGHTNESS - test area is too dark",
    "HIGH BRIGHTNESS - glare / over-exposure risk",
    "Turn on the LEDs or move somewhere brighter",
    "Close the enclosure; avoid sunlight and strong lamps" },
  { "Temperature", "C", 18.0f, 32.0f, 2.0f,
    "ROOM TEMPERATURE TOO LOW",
    "ROOM TEMPERATURE TOO HIGH",
    "Warm the room or wait for room temperature",
    "Move away from heat; use a fan or AC to cool" },
  { "Humidity", "%RH", 30.0f, 70.0f, 5.0f,
    "HUMIDITY TOO LOW - air is too dry",
    "HUMIDITY TOO HIGH - test strips may absorb moisture",
    "Avoid AC/heater airflow; strip pads dry too fast",
    "Ventilate, keep strips sealed, use a drier room" },
};
SensorLimit limits[SENSOR_COUNT] = {DEFAULT_LIMITS[0], DEFAULT_LIMITS[1], DEFAULT_LIMITS[2]};

// ---------------------------------------------------------------------------
// Moving-average filter
// ---------------------------------------------------------------------------
template <size_t N>
class MovingAverage {
 public:
  float add(float v) {
    buf_[idx_] = v;
    idx_ = (idx_ + 1) % N;
    if (count_ < N) count_++;
    float sum = 0;
    for (size_t i = 0; i < count_; i++) sum += buf_[i];
    return sum / count_;
  }
  void reset() { idx_ = 0; count_ = 0; }

 private:
  float  buf_[N] = {};
  size_t idx_ = 0, count_ = 0;
};

// ---------------------------------------------------------------------------
// Simulator - realistic values with slow drift + noise
// ---------------------------------------------------------------------------
class EnvironmentSimulator {
 public:
  // Keep simulated climate close to the real room by anchoring to real data.
  void anchor(float tempC, float humPct) { baseTemp_ = tempC; baseHum_ = humPct; }

  float lux(uint32_t ms) const {
    const float t = ms / 1000.0f;
    // Indoor lighting ~420 lux, slow +/-60 lux drift (90 s period), +/-12 noise
    return fmaxf(0.0f, 420.0f + 60.0f * sinf(TWO_PI * t / 90.0f) + noise(12.0f));
  }
  float temperature(uint32_t ms) const {
    const float t = ms / 1000.0f;
    return baseTemp_ + 0.4f * sinf(TWO_PI * t / 300.0f) + noise(0.15f);
  }
  float humidity(uint32_t ms) const {
    const float t = ms / 1000.0f;
    return constrain(baseHum_ + 2.0f * sinf(TWO_PI * t / 240.0f) + noise(0.8f), 20.0f, 95.0f);
  }

 private:
  static float noise(float amplitude) {
    return ((float)esp_random() / (float)UINT32_MAX * 2.0f - 1.0f) * amplitude;
  }
  float baseTemp_ = 28.0f;
  float baseHum_  = 65.0f;
};

// ---------------------------------------------------------------------------
// BH1750 light sensor manager
// ---------------------------------------------------------------------------
class LightSensor {
 public:
  void begin() {
    lastRetry_ = millis();
    detect();
  }

  Measurement read(uint32_t now) {
    if (!ready_ && now - lastRetry_ >= Config::SENSOR_RETRY_MS) {
      lastRetry_ = now;
      detect();
    }
    if (ready_) {
      const float lux = meter_.readLightLevel();   // negative on error
      if (!isnan(lux) && lux >= 0) {
        fails_ = 0;
        return {lux, Source::Real};
      }
      if (++fails_ >= Config::MAX_FAILS) {
        ready_ = false;
        Serial.println(F("[WARN] BH1750 stopped responding - will retry"));
      }
    }
    return {};
  }

  bool detect() {
    const uint8_t addrs[] = {0x23, 0x5C};
    for (uint8_t a : addrs) {
      Wire.beginTransmission(a);
      if (Wire.endTransmission() == 0 &&
          meter_.begin(BH1750::CONTINUOUS_HIGH_RES_MODE, a, &Wire)) {
        ready_ = true;
        addr_  = a;
        fails_ = 0;
        Serial.printf("[OK]   BH1750 detected at 0x%02X\r\n", a);
        return true;
      }
    }
    ready_ = false;
    return false;
  }

  bool    ready()   const { return ready_; }
  uint8_t address() const { return addr_; }

 private:
  BH1750   meter_;
  bool     ready_ = false;
  uint8_t  addr_ = 0, fails_ = 0;
  uint32_t lastRetry_ = 0;
};

// ---------------------------------------------------------------------------
// DHT11 temperature / humidity manager
// ---------------------------------------------------------------------------
class ClimateSensor {
 public:
  ClimateSensor() : dht_(Config::DHT_PIN, Config::DHT_TYPE) {}
  void begin() { dht_.begin(); }

  // Brief dropouts reuse the last good value (HOLD).
  void read(Measurement& temp, Measurement& hum) {
    const float t = dht_.readTemperature();
    const float h = dht_.readHumidity();
    if (!isnan(t) && !isnan(h)) {
      fails_ = 0;
      lastT_ = t; lastH_ = h; hasLast_ = true;
      temp = {t, Source::Real};
      hum  = {h, Source::Real};
      return;
    }
    if (fails_ < 255) fails_++;
    if (hasLast_ && fails_ < Config::MAX_FAILS) {
      temp = {lastT_, Source::Held};
      hum  = {lastH_, Source::Held};
    } else {
      temp = {}; hum = {};
    }
  }

  bool    healthy() const { return hasLast_ && fails_ < Config::MAX_FAILS; }
  uint8_t fails()   const { return fails_; }

 private:
  DHT     dht_;
  uint8_t fails_ = 0;
  bool    hasLast_ = false;
  float   lastT_ = NAN, lastH_ = NAN;
};

// ---------------------------------------------------------------------------
// Globals
// ---------------------------------------------------------------------------
LightSensor          light;
ClimateSensor        climate;
EnvironmentSimulator sim;
MovingAverage<5>     luxFilter;
Source               lastLuxSource = Source::Missing;
OutputMode           mode = OutputMode::Table;
Level                prevLevel[SENSOR_COUNT] = {Level::Ok, Level::Ok, Level::Ok};
Level                ledLevel = Level::Ok;
uint32_t             sampleCount = 0;
uint32_t             lastSample = 0;
uint32_t             alertEvents = 0;
bool                 csvHeaderPrinted = false;
String               cmdBuffer;

// ---------------------------------------------------------------------------
// Threshold evaluation
// ---------------------------------------------------------------------------
Level classify(const Measurement& m, const SensorLimit& L, Level prev) {
  if (!m.valid()) return Level::NoData;
  const float v = m.value;
  const float hyst = L.warnBand * 0.5f;   // alert stays until clearly back inside
  if (v < L.min || (prev == Level::AlertLow  && v < L.min + hyst)) return Level::AlertLow;
  if (v > L.max || (prev == Level::AlertHigh && v > L.max - hyst)) return Level::AlertHigh;
  if (v < L.min + L.warnBand) return Level::WarnLow;
  if (v > L.max - L.warnBand) return Level::WarnHigh;
  return Level::Ok;
}

Evaluation evaluate(const Measurement m[SENSOR_COUNT]) {
  Evaluation e;
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    e.level[i] = classify(m[i], limits[i], prevLevel[i]);
    if (isAlert(e.level[i]))   e.alerts++;
    if (isWarning(e.level[i])) e.warnings++;
    switch (m[i].source) {
      case Source::Real:      e.real++; break;
      case Source::Held:      e.held++; break;
      case Source::Simulated: e.simulated++; break;
      default:                e.missing++; break;
    }
  }
  if (e.alerts)                       e.overall = Overall::NotSuitable;
  else if (e.warnings)                e.overall = Overall::Caution;
  else if (e.simulated || e.held)     e.overall = Overall::Demo;
  else                                e.overall = Overall::Optimal;
  return e;
}

const char* alertMessage(uint8_t i, Level l) {
  switch (l) {
    case Level::AlertLow:  return limits[i].lowAlert;
    case Level::AlertHigh: return limits[i].highAlert;
    case Level::WarnLow:   return "approaching MINIMUM limit";
    case Level::WarnHigh:  return "approaching MAXIMUM limit";
    case Level::NoData:    return "NO DATA - sensor not responding";
    default:               return "within limits";
  }
}

const char* actionFor(uint8_t i, Level l) {
  switch (l) {
    case Level::AlertLow:  case Level::WarnLow:  return limits[i].lowAction;
    case Level::AlertHigh: case Level::WarnHigh: return limits[i].highAction;
    case Level::NoData:    return "Check the sensor wiring, then type r to rescan";
    default:               return "";
  }
}

// Prints one line per state change (raised / cleared), like an event log.
void reportTransitions(const Measurement m[SENSOR_COUNT], const Evaluation& e) {
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    const Level now = e.level[i], before = prevLevel[i];
    if (now == before) continue;
    const SensorLimit& L = limits[i];
    if (isAlert(now)) {
      alertEvents++;
      if (now == Level::NoData)
        Serial.printf("\r\n>>> [ALERT RAISED]  %s: %s\r\n", L.name, alertMessage(i, now));
      else
        Serial.printf("\r\n>>> [ALERT RAISED]  %s (%.1f %s)\r\n", alertMessage(i, now), m[i].value, L.unit);
    } else if (isWarning(now)) {
      Serial.printf("\r\n>>> [WARNING]       %s %s (%.1f %s)\r\n", L.name, alertMessage(i, now), m[i].value, L.unit);
    } else if (isAlert(before) || isWarning(before)) {
      Serial.printf("\r\n>>> [CLEARED]       %s back within limits (%.1f %s)\r\n", L.name, m[i].value, L.unit);
    }
  }
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------
constexpr int TABLE_WIDTH = 58;   // fits the Arduino IDE Serial Monitor without wrapping

void printDivider(char c) {
  for (int i = 0; i < TABLE_WIDTH; i++) Serial.print(c);
  Serial.print("\r\n");
}

void printTable(const Measurement m[SENSOR_COUNT], const Evaluation& e) {
  Serial.print("\r\n");
  printDivider('=');
  Serial.printf(" CHROMAVERDICT  |  reading #%lu  |  uptime %lu s\r\n",
                (unsigned long)sampleCount, (unsigned long)(millis() / 1000));
  printDivider('=');
  Serial.print(" SENSOR         VALUE         MIN      MAX   STATUS\r\n");
  printDivider('-');
  bool anySim = false, anyHeld = false;
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    const SensorLimit& L = limits[i];
    // Marker after the unit: '*' = simulation mode, '^' = last value held
    const char mark = m[i].source == Source::Simulated ? '*'
                    : m[i].source == Source::Held      ? '^' : ' ';
    anySim  |= mark == '*';
    anyHeld |= mark == '^';
    if (m[i].valid())
      Serial.printf(" %-11s %8.1f %-4s%c %7.1f  %7.1f   %s\r\n",
                    L.name, m[i].value, L.unit, mark, L.min, L.max, levelText(e.level[i]));
    else
      Serial.printf(" %-11s %8s %-4s  %7.1f  %7.1f   %s\r\n",
                    L.name, "---", L.unit, L.min, L.max, levelText(e.level[i]));
  }
  if (anySim)  Serial.print(" * simulation mode\r\n");
  if (anyHeld) Serial.print(" ^ last value held (brief sensor dropout)\r\n");
  printDivider('-');

  // ---- Alerts ----
  Serial.printf(" ALERTS (%u)\r\n", e.alerts);
  if (!e.alerts) Serial.print("   none\r\n");
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    if (!isAlert(e.level[i])) continue;
    const SensorLimit& L = limits[i];
    if (e.level[i] == Level::NoData) {
      Serial.printf("   [!] %s: %s\r\n", L.name, alertMessage(i, e.level[i]));
    } else {
      const bool low = e.level[i] == Level::AlertLow;
      Serial.printf("   [!] %s\r\n       %.1f %s is %s the %s (%.1f %s)\r\n",
                    alertMessage(i, e.level[i]), m[i].value, L.unit,
                    low ? "below" : "above", low ? "minimum" : "maximum",
                    low ? L.min : L.max, L.unit);
    }
    Serial.printf("       -> %s\r\n", actionFor(i, e.level[i]));
  }

  // ---- Warnings ----
  Serial.printf(" WARNINGS (%u)\r\n", e.warnings);
  if (!e.warnings) Serial.print("   none\r\n");
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    if (!isWarning(e.level[i])) continue;
    const SensorLimit& L = limits[i];
    const bool low = e.level[i] == Level::WarnLow;
    Serial.printf("   [~] %s %s\r\n       %.1f %s (limit %.1f %s)\r\n", L.name, alertMessage(i, e.level[i]),
                  m[i].value, L.unit, low ? L.min : L.max, L.unit);
    Serial.printf("       -> %s\r\n", actionFor(i, e.level[i]));
  }

  // ---- Overall ----
  printDivider('-');
  Serial.printf(" OVERALL STATUS : %s\r\n", overallText(e.overall));
  Serial.printf("   %s\r\n", overallMeaning(e.overall));
  Serial.printf(" Alerts %u | Warnings %u\r\n", e.alerts, e.warnings);
  Serial.printf(" Data   %u real | %u held | %u simulated | %u missing\r\n",
                e.real, e.held, e.simulated, e.missing);
  printDivider('=');
}

void printCsv(const Measurement m[SENSOR_COUNT], const Evaluation& e) {
  if (!csvHeaderPrinted) {
    Serial.println(F("sample,uptime_s,lux,lux_src,lux_status,temp_c,temp_src,temp_status,"
                     "hum_pct,hum_src,hum_status,alerts,warnings,overall"));
    csvHeaderPrinted = true;
  }
  Serial.printf("%lu,%lu", (unsigned long)sampleCount, (unsigned long)(millis() / 1000));
  for (uint8_t i = 0; i < SENSOR_COUNT; i++)
    Serial.printf(",%.1f,%s,%s", m[i].value, sourceTag(m[i].source), levelText(e.level[i]));
  Serial.printf(",%u,%u,%s\r\n", e.alerts, e.warnings, overallText(e.overall));
}

void printJson(const Measurement m[SENSOR_COUNT], const Evaluation& e) {
  static const char* keys[SENSOR_COUNT] = {"light", "temperature", "humidity"};
  Serial.printf("{\"sample\":%lu,\"uptime_s\":%lu", (unsigned long)sampleCount,
                (unsigned long)(millis() / 1000));
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    Serial.printf(",\"%s\":{\"value\":", keys[i]);
    if (m[i].valid()) Serial.printf("%.1f", m[i].value); else Serial.print("null");
    Serial.printf(",\"unit\":\"%s\",\"source\":\"%s\",\"min\":%.1f,\"max\":%.1f,\"status\":\"%s\"}",
                  limits[i].unit, sourceTag(m[i].source), limits[i].min, limits[i].max,
                  levelText(e.level[i]));
  }
  Serial.print(",\"alerts\":[");
  bool first = true;
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    if (!isAlert(e.level[i]) && !isWarning(e.level[i])) continue;
    Serial.printf("%s\"%s: %s\"", first ? "" : ",", limits[i].name, alertMessage(i, e.level[i]));
    first = false;
  }
  Serial.printf("],\"overall\":\"%s\"}\n", overallText(e.overall));
}

void printLimits() {
  Serial.print("\r\n");
  Serial.println(F("--------------------- CURRENT LIMITS ---------------------"));
  Serial.println(F(" SENSOR        MIN       MAX      WARN BAND   UNIT"));
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    Serial.printf(" %-12s %7.1f   %7.1f    %7.1f    %s\r\n", limits[i].name, limits[i].min,
                  limits[i].max, limits[i].warnBand, limits[i].unit);
  }
  Serial.println(F(" Change:  set <light|temp|hum> <min|max|band> <value>"));
  Serial.println(F("----------------------------------------------------------"));
}

void printStatus() {
  Serial.print("\r\n");
  Serial.println(F("----------- SENSOR STATUS -----------"));
  if (Config::LIGHT_SIMULATION_ONLY) Serial.println(F(" BH1750 : SIMULATION MODE (light values are simulated)"));
  else if (light.ready()) Serial.printf(" BH1750 : OK at 0x%02X\r\n", light.address());
  else               Serial.println(F(" BH1750 : NOT DETECTED (retrying every 10 s)"));
  Serial.printf(" DHT11  : %s (consecutive fails: %u)\r\n",
                climate.healthy() ? "OK" : "NOT RESPONDING", climate.fails());
  Serial.printf(" Simulation fallback : %s\r\n", Config::SIMULATION_FALLBACK ? "ON" : "OFF");
  Serial.printf(" Alert events so far : %lu\r\n", (unsigned long)alertEvents);
  Serial.printf(" Uptime : %lus   Free heap : %u bytes\r\n",
                (unsigned long)(millis() / 1000), (unsigned)ESP.getFreeHeap());
  Serial.println(F("-------------------------------------"));
}

void printHelp() {
  Serial.print("\r\n");
  Serial.println(F("Commands: t=table c=CSV j=JSON l=limits s=status"));
  Serial.println(F("          r=rescan h=help reset=default limits"));
  Serial.println(F("          set <light|temp|hum> <min|max|band> <value>"));
  Serial.println(F("          example: set temp max 30"));
}

// ---------------------------------------------------------------------------
// Serial command handling (line based)
// ---------------------------------------------------------------------------
void applySetCommand(const String& line) {
  char sensor[12] = {0}, field[8] = {0};
  float value = NAN;
  if (sscanf(line.c_str(), "set %11s %7s %f", sensor, field, &value) != 3) {
    Serial.println(F("[ERR] usage: set <light|temp|hum> <min|max|band> <value>"));
    return;
  }
  int idx = -1;
  if (!strcmp(sensor, "light") || !strcmp(sensor, "lux"))               idx = IDX_LIGHT;
  else if (!strcmp(sensor, "temp") || !strcmp(sensor, "temperature"))   idx = IDX_TEMP;
  else if (!strcmp(sensor, "hum") || !strcmp(sensor, "humidity"))       idx = IDX_HUM;
  if (idx < 0) { Serial.println(F("[ERR] sensor must be light, temp or hum")); return; }

  SensorLimit candidate = limits[idx];
  if (!strcmp(field, "min"))       candidate.min = value;
  else if (!strcmp(field, "max"))  candidate.max = value;
  else if (!strcmp(field, "band")) candidate.warnBand = value;
  else { Serial.println(F("[ERR] field must be min, max or band")); return; }

  if (candidate.min >= candidate.max || candidate.warnBand < 0 ||
      candidate.warnBand * 2 >= candidate.max - candidate.min) {
    Serial.println(F("[ERR] invalid: need min < max and band < (max-min)/2"));
    return;
  }
  limits[idx] = candidate;
  Serial.printf("[OK] %s %s set to %.1f %s\r\n", limits[idx].name, field, value, limits[idx].unit);
  printLimits();
}

void handleLine(String line) {
  line.trim();
  line.toLowerCase();
  if (line.isEmpty()) return;
  if (line.startsWith("set "))  { applySetCommand(line); return; }
  if (line == "reset") {
    for (uint8_t i = 0; i < SENSOR_COUNT; i++) limits[i] = DEFAULT_LIMITS[i];
    Serial.println(F("[OK] default limits restored"));
    printLimits();
    return;
  }
  switch (line[0]) {
    case 't': mode = OutputMode::Table; Serial.println(F("[MODE] table")); break;
    case 'c': mode = OutputMode::Csv; csvHeaderPrinted = false; Serial.println(F("[MODE] CSV")); break;
    case 'j': mode = OutputMode::Json; Serial.println(F("[MODE] JSON")); break;
    case 'l': printLimits(); break;
    case 's': printStatus(); break;
    case 'r':
      if (Config::LIGHT_SIMULATION_ONLY) Serial.println(F("[INFO] light is in SIMULATION MODE - no rescan needed"));
      else { Serial.println(F("[SCAN] re-detecting BH1750...")); light.detect(); }
      break;
    case 'h': case '?': printHelp(); break;
    default:  Serial.println(F("[ERR] unknown command - type h for help")); break;
  }
}

void handleSerialInput() {
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (cmdBuffer.length()) handleLine(cmdBuffer);
      cmdBuffer = "";
    } else if (cmdBuffer.length() < 64) {
      cmdBuffer += c;
    }
  }
}

// ---------------------------------------------------------------------------
// Status LED: fast blink = alert, slow blink = warning, off = OK
// ---------------------------------------------------------------------------
void updateStatusLed(uint32_t now) {
  uint32_t period = 0;
  if (isAlert(ledLevel))        period = 200;
  else if (isWarning(ledLevel)) period = 1000;
  digitalWrite(Config::STATUS_LED_PIN, period ? ((now / period) % 2) : LOW);
}

// ---------------------------------------------------------------------------
// One measurement cycle
// ---------------------------------------------------------------------------
void sampleOnce() {
  const uint32_t now = millis();
  sampleCount++;
  Measurement m[SENSOR_COUNT];

  // ---- Light ----
  if (Config::LIGHT_SIMULATION_ONLY)
    m[IDX_LIGHT] = {sim.lux(now), Source::Simulated};
  else
    m[IDX_LIGHT] = light.read(now);
  if (!m[IDX_LIGHT].valid() && Config::SIMULATION_FALLBACK)
    m[IDX_LIGHT] = {sim.lux(now), Source::Simulated};
  if (m[IDX_LIGHT].source != lastLuxSource) { luxFilter.reset(); lastLuxSource = m[IDX_LIGHT].source; }
  if (m[IDX_LIGHT].valid()) m[IDX_LIGHT].value = luxFilter.add(m[IDX_LIGHT].value);

  // ---- Temperature / humidity ----
  climate.read(m[IDX_TEMP], m[IDX_HUM]);
  if (m[IDX_TEMP].source == Source::Real) sim.anchor(m[IDX_TEMP].value, m[IDX_HUM].value);
  if (!m[IDX_TEMP].valid() && Config::SIMULATION_FALLBACK) {
    m[IDX_TEMP] = {sim.temperature(now), Source::Simulated};
    m[IDX_HUM]  = {sim.humidity(now),    Source::Simulated};
  }

  // ---- Thresholds, alerts, overall status ----
  const Evaluation e = evaluate(m);
  reportTransitions(m, e);
  switch (mode) {
    case OutputMode::Table: printTable(m, e); break;
    case OutputMode::Csv:   printCsv(m, e); break;
    case OutputMode::Json:  printJson(m, e); break;
  }

  // Worst level drives the LED
  ledLevel = Level::Ok;
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    prevLevel[i] = e.level[i];
    if (isAlert(e.level[i])) ledLevel = e.level[i];
    else if (isWarning(e.level[i]) && !isAlert(ledLevel)) ledLevel = e.level[i];
  }
}

// ---------------------------------------------------------------------------
// Arduino entry points
// ---------------------------------------------------------------------------
void setup() {
  Serial.begin(115200);
  delay(1000);
  esp_log_level_set("i2c.master", ESP_LOG_NONE);   // hide low-level I2C noise
  pinMode(Config::STATUS_LED_PIN, OUTPUT);
  digitalWrite(Config::STATUS_LED_PIN, LOW);

  Serial.print("\r\n");
  Serial.println(F("##########################################################"));
  Serial.println(F("#  CHROMAVERDICT - Stage 1 Environmental Monitor (v3)    #"));
  Serial.println(F("#  ESP32 + BH1750 (light) + DHT11 (temp/humidity)        #"));
  Serial.println(F("#  Limits, alerts and overall test-condition status      #"));
  Serial.println(F("##########################################################"));

  if (Config::LIGHT_SIMULATION_ONLY) {
    Serial.println(F("[INFO] Light: simulation mode (values marked *)"));
    Serial.println(F("       Real BH1750: LIGHT_SIMULATION_ONLY = false"));
  } else {
    Wire.begin(Config::I2C_SDA_PIN, Config::I2C_SCL_PIN);
    Wire.setTimeOut(50);
    light.begin();
  }
  if (!Config::LIGHT_SIMULATION_ONLY && !light.ready()) {
    Serial.println(Config::SIMULATION_FALLBACK
                   ? F("[WARN] BH1750 not detected - using SIMULATED light values [SIM]")
                   : F("[WARN] BH1750 not detected"));
  }
  climate.begin();
  Serial.printf("[INFO] DHT11 on GPIO %d\r\n", Config::DHT_PIN);

  printLimits();
  printHelp();
  lastSample = millis() - Config::SAMPLE_INTERVAL_MS;   // sample immediately
}

void loop() {
  handleSerialInput();
  const uint32_t now = millis();
  if (now - lastSample >= Config::SAMPLE_INTERVAL_MS) {
    lastSample = now;
    sampleOnce();
  }
  updateStatusLed(now);
}
