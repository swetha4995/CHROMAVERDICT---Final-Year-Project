/*
 * ============================================================================
 *  CHROMAVERDICT - Test Environment Monitor (v5)
 * ============================================================================
 *  Board   : ESP32-WROOM-32 DevKit V1   (Arduino IDE board: "ESP32 Dev Module")
 *  Sensors : BH1750 light sensor  -> I2C  SDA = GPIO 21, SCL = GPIO 22
 *            DHT11  temp/humidity -> DATA = GPIO 4
 *  LED     : on-board blue LED (GPIO 2)  fast blink = alert, slow blink = caution
 *  Serial  : 115200 baud
 *  Wi-Fi   : hotspot "CHROMAVERDICT" / password "chroma2026" -> http://192.168.4.1
 *
 *  Only REAL sensor readings are used. A sensor that is not connected is
 *  reported as NOT CONNECTED with a wiring suggestion - values are never
 *  invented.
 *
 *  Every 2 s:
 *    1. read light, temperature and humidity (with plausibility checks)
 *    2. compare each value with its own MINIMUM and MAXIMUM limit
 *    3. raise alerts ("ROOM TEMPERATURE TOO HIGH", "LOW BRIGHTNESS", ...)
 *    4. give suggestions and one overall STATUS:
 *         READY     - all within limits and stable for 30 s
 *         CAUTION   - stable, but a value is close to a limit
 *         WAIT      - within limits, still settling
 *         NOT READY - an alert is active or a sensor is missing
 *
 *  Production features: limits saved in flash (survive reboot), watchdog,
 *  sensor auto-reconnect, plausibility checks, alert hysteresis,
 *  reset-reason report, non-blocking main loop.
 *
 *  Serial commands:  l = limits   set <light|temp|hum> <min|max|band> <value>
 *                    reset = default limits   s = system status
 *                    r = reconnect light sensor   h = help
 * ============================================================================
 */

#include <Wire.h>
#include <WiFi.h>
#include <WebServer.h>
#include <Preferences.h>
#include <math.h>
#include <BH1750.h>   // "BH1750" by Christopher Laws
#include <DHT.h>      // "DHT sensor library" by Adafruit
#include "esp_log.h"
#include "esp_task_wdt.h"
#include "Types.h"
#include "WebPage.h"

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
namespace Config {
constexpr int      I2C_SDA_PIN        = 21;
constexpr int      I2C_SCL_PIN        = 22;
constexpr int      DHT_PIN            = 4;
constexpr uint8_t  DHT_TYPE           = DHT11;
constexpr int      STATUS_LED_PIN     = 2;

constexpr uint32_t SAMPLE_INTERVAL_MS = 2000;    // DHT11 needs >= 1 s
constexpr uint32_t RECONNECT_MS       = 10000;   // retry a missing light sensor
constexpr uint8_t  MAX_FAILS          = 3;       // failed reads before "not connected"
constexpr uint32_t STABLE_NEEDED_S    = 30;      // stable time before READY
constexpr uint8_t  TREND_WINDOW       = 5;       // samples per trend window
constexpr uint32_t WATCHDOG_MS        = 10000;   // reboot if the loop hangs

constexpr bool     WIFI_ENABLED       = true;
constexpr char     WIFI_SSID[]        = "CHROMAVERDICT";
constexpr char     WIFI_PASSWORD[]    = "chroma2026";   // min 8 characters

// Physical sensor ranges - readings outside are treated as sensor errors.
constexpr float LUX_VALID_MAX  = 65535.0f;
constexpr float TEMP_VALID_MIN = 0.0f,  TEMP_VALID_MAX = 50.0f;   // DHT11
constexpr float HUM_VALID_MIN  = 5.0f,  HUM_VALID_MAX  = 95.0f;   // DHT11
}  // namespace Config

constexpr uint8_t IDX_LIGHT = 0, IDX_TEMP = 1, IDX_HUM = 2;
constexpr uint8_t HISTORY_LEN = 60;    // 60 x 2 s = last 2 minutes

// ---------------------------------------------------------------------------
// Default limits (separate MIN and MAX per sensor) for reading pH test strips
// indoors. Validate with your own experiments. Changes made with "set" are
// saved in flash and survive a reboot; "reset" restores these defaults.
// ---------------------------------------------------------------------------
const SensorLimit DEFAULT_LIMITS[SENSOR_COUNT] = {
  { "Light", "lux", 300.0f, 1500.0f, 100.0f,
    "LOW BRIGHTNESS - test area is too dark",
    "HIGH BRIGHTNESS - glare / over-exposure risk",
    "Switch on the enclosure LEDs or move to a brighter place",
    "Close the enclosure and avoid direct sunlight or strong lamps",
    "LIGHT SENSOR NOT CONNECTED",
    "Check BH1750 wiring: VCC->3V3, GND->GND, SDA->D21, SCL->D22, then type r" },
  { "Temperature", "C", 18.0f, 32.0f, 2.0f,
    "ROOM TEMPERATURE TOO LOW",
    "ROOM TEMPERATURE TOO HIGH",
    "Warm the room or wait until it reaches normal room temperature",
    "Move away from heat sources, use a fan or AC and let the room cool",
    "TEMPERATURE SENSOR NOT CONNECTED",
    "Check DHT11 wiring: + ->3V3, - ->GND, S/OUT->D4" },
  { "Humidity", "%RH", 30.0f, 70.0f, 5.0f,
    "HUMIDITY TOO LOW - air is too dry",
    "HUMIDITY TOO HIGH - test strips may absorb moisture",
    "Keep away from AC/heater air flow; strip pads may dry too fast",
    "Ventilate the room, keep strips sealed, test in a drier place",
    "HUMIDITY SENSOR NOT CONNECTED",
    "Check DHT11 wiring: + ->3V3, - ->GND, S/OUT->D4" },
};
SensorLimit limits[SENSOR_COUNT] = {DEFAULT_LIMITS[0], DEFAULT_LIMITS[1], DEFAULT_LIMITS[2]};

// ---------------------------------------------------------------------------
// Moving-average filter (smooths light flicker)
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
// History ring buffer (trend + dashboard charts)
// ---------------------------------------------------------------------------
class History {
 public:
  void push(const Reading r[SENSOR_COUNT]) {
    for (uint8_t i = 0; i < SENSOR_COUNT; i++) buf_[i][head_] = r[i].ok ? r[i].value : NAN;
    head_ = (head_ + 1) % HISTORY_LEN;
    if (count_ < HISTORY_LEN) count_++;
  }
  uint8_t count() const { return count_; }
  // k = 0 oldest ... count()-1 newest
  float at(uint8_t s, uint8_t k) const { return buf_[s][(head_ + HISTORY_LEN - count_ + k) % HISTORY_LEN]; }

 private:
  float   buf_[SENSOR_COUNT][HISTORY_LEN] = {};
  uint8_t head_ = 0, count_ = 0;
};

// ---------------------------------------------------------------------------
// BH1750 light sensor
// ---------------------------------------------------------------------------
class LightSensor {
 public:
  void begin() { lastTry_ = millis(); connect(); }

  Reading read(uint32_t now) {
    if (!connected_ && now - lastTry_ >= Config::RECONNECT_MS) { lastTry_ = now; connect(); }
    if (!connected_) return {};
    const float lux = meter_.readLightLevel();   // negative on error
    if (!isnan(lux) && lux >= 0 && lux <= Config::LUX_VALID_MAX) {
      fails_ = 0;
      return {filter_.add(lux), true};
    }
    if (++fails_ >= Config::MAX_FAILS) {
      connected_ = false;
      filter_.reset();
      Serial.println(F("[WARN] Light sensor stopped responding - reconnecting every 10 s"));
    }
    return {};
  }

  bool connect() {
    const uint8_t addrs[] = {0x23, 0x5C};
    for (uint8_t a : addrs) {
      Wire.beginTransmission(a);
      if (Wire.endTransmission() == 0 && meter_.begin(BH1750::CONTINUOUS_HIGH_RES_MODE, a, &Wire)) {
        connected_ = true; addr_ = a; fails_ = 0; filter_.reset();
        Serial.printf("[OK] Light sensor (BH1750) connected at 0x%02X\n", a);
        return true;
      }
    }
    connected_ = false;
    return false;
  }

  bool    connected() const { return connected_; }
  uint8_t address()   const { return addr_; }

 private:
  BH1750           meter_;
  MovingAverage<5> filter_;
  bool             connected_ = false;
  uint8_t          addr_ = 0, fails_ = 0;
  uint32_t         lastTry_ = 0;
};

// ---------------------------------------------------------------------------
// DHT11 temperature / humidity sensor
// A single failed read reuses the previous real value (DHT11 occasionally
// misses a reading); after MAX_FAILS in a row it is reported as missing.
// ---------------------------------------------------------------------------
class ClimateSensor {
 public:
  ClimateSensor() : dht_(Config::DHT_PIN, Config::DHT_TYPE) {}
  void begin() { dht_.begin(); }

  void read(Reading& temp, Reading& hum) {
    const float t = dht_.readTemperature();
    const float h = dht_.readHumidity();
    const bool valid = !isnan(t) && !isnan(h) &&
                       t >= Config::TEMP_VALID_MIN && t <= Config::TEMP_VALID_MAX &&
                       h >= Config::HUM_VALID_MIN && h <= Config::HUM_VALID_MAX;
    if (valid) {
      fails_ = 0; lastT_ = t; lastH_ = h; hasLast_ = true;
    } else if (fails_ < 255) {
      fails_++;
    }
    if (hasLast_ && fails_ < Config::MAX_FAILS) {
      temp = {lastT_, true};
      hum  = {lastH_, true};
    } else {
      temp = {}; hum = {};
    }
  }

  bool connected() const { return hasLast_ && fails_ < Config::MAX_FAILS; }

 private:
  DHT     dht_;
  uint8_t fails_ = 0;
  bool    hasLast_ = false;
  float   lastT_ = NAN, lastH_ = NAN;
};

// ---------------------------------------------------------------------------
// Globals
// ---------------------------------------------------------------------------
LightSensor   light;
ClimateSensor climate;
History       history;
Snapshot      snap;
Preferences   prefs;
WebServer     server(80);
bool          wifiUp = false;

Level    prevLevel[SENSOR_COUNT] = {Level::Ok, Level::Ok, Level::Ok};
uint32_t sampleCount = 0, lastSample = 0, stableMs = 0, alertEvents = 0;
String   cmdBuffer;

// ---------------------------------------------------------------------------
// Limits: persistence in flash
// ---------------------------------------------------------------------------
void saveLimits() {
  prefs.begin("chroma", false);
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    prefs.putFloat((String("mn") + i).c_str(), limits[i].min);
    prefs.putFloat((String("mx") + i).c_str(), limits[i].max);
    prefs.putFloat((String("bd") + i).c_str(), limits[i].warnBand);
  }
  prefs.end();
}

void loadLimits() {
  prefs.begin("chroma", true);
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    SensorLimit c = DEFAULT_LIMITS[i];
    c.min      = prefs.getFloat((String("mn") + i).c_str(), c.min);
    c.max      = prefs.getFloat((String("mx") + i).c_str(), c.max);
    c.warnBand = prefs.getFloat((String("bd") + i).c_str(), c.warnBand);
    // Ignore corrupted / inconsistent stored values
    if (c.min < c.max && c.warnBand >= 0 && c.warnBand * 2 < c.max - c.min) limits[i] = c;
  }
  prefs.end();
}

int sensorIndex(const String& name) {
  if (name == "light" || name == "lux")        return IDX_LIGHT;
  if (name == "temp" || name == "temperature") return IDX_TEMP;
  if (name == "hum" || name == "humidity")     return IDX_HUM;
  return -1;
}

bool changeLimit(const String& sensor, const String& field, float value, String& msg) {
  const int idx = sensorIndex(sensor);
  if (idx < 0)      { msg = "Sensor must be light, temp or hum"; return false; }
  if (isnan(value)) { msg = "Value must be a number"; return false; }
  SensorLimit c = limits[idx];
  if (field == "min")       c.min = value;
  else if (field == "max")  c.max = value;
  else if (field == "band") c.warnBand = value;
  else { msg = "Field must be min, max or band"; return false; }
  if (c.min >= c.max || c.warnBand < 0 || c.warnBand * 2 >= c.max - c.min) {
    msg = "Invalid: min must be below max, and band less than half of (max - min)";
    return false;
  }
  limits[idx] = c;
  saveLimits();
  msg = String(c.name) + " " + field + " set to " + String(value, 1) + " " + c.unit + " (saved)";
  return true;
}

void resetLimits() {
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) limits[i] = DEFAULT_LIMITS[i];
  saveLimits();
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------
Level classify(const Reading& r, const SensorLimit& L, Level prev) {
  if (!r.ok) return Level::NotConnected;
  const float v = r.value, hyst = L.warnBand * 0.5f;   // hysteresis stops flicker at a limit
  if (v < L.min || (prev == Level::TooLow  && v < L.min + hyst)) return Level::TooLow;
  if (v > L.max || (prev == Level::TooHigh && v > L.max - hyst)) return Level::TooHigh;
  if (v < L.min + L.warnBand) return Level::NearMin;
  if (v > L.max - L.warnBand) return Level::NearMax;
  return Level::Ok;
}

Trend computeTrend(uint8_t i) {
  const uint8_t w = Config::TREND_WINDOW, n = history.count();
  if (n < 2 * w) return Trend::Unknown;
  float older = 0, newer = 0;
  for (uint8_t k = 0; k < w; k++) {
    const float a = history.at(i, n - 2 * w + k), b = history.at(i, n - w + k);
    if (isnan(a) || isnan(b)) return Trend::Unknown;
    older += a; newer += b;
  }
  older /= w; newer /= w;
  float thr = (i == IDX_LIGHT) ? fmaxf(15.0f, fabsf(newer) * 0.08f)
            : (i == IDX_TEMP)  ? 0.3f
                               : 1.5f;   // DHT11 humidity has 1 % steps
  const float d = newer - older;
  return d > thr ? Trend::Rising : d < -thr ? Trend::Falling : Trend::Stable;
}

const char* alertTitle(uint8_t i, Level l) {
  switch (l) {
    case Level::TooLow:       return limits[i].lowAlert;
    case Level::TooHigh:      return limits[i].highAlert;
    case Level::NotConnected: return limits[i].missingAlert;
    default:                  return "";
  }
}

const char* suggestionFor(uint8_t i, Level l) {
  switch (l) {
    case Level::TooLow:  case Level::NearMin: return limits[i].lowAction;
    case Level::TooHigh: case Level::NearMax: return limits[i].highAction;
    case Level::NotConnected:                 return limits[i].missingAction;
    default:                                  return "";
  }
}

String detailFor(uint8_t i, const Reading& r, Level l) {
  const SensorLimit& L = limits[i];
  char b[96];
  switch (l) {
    case Level::TooLow:  snprintf(b, sizeof(b), "%.1f %s is below the minimum %.1f %s", r.value, L.unit, L.min, L.unit); break;
    case Level::TooHigh: snprintf(b, sizeof(b), "%.1f %s is above the maximum %.1f %s", r.value, L.unit, L.max, L.unit); break;
    case Level::NearMin: snprintf(b, sizeof(b), "%s %.1f %s is close to the minimum %.1f %s", L.name, r.value, L.unit, L.min, L.unit); break;
    case Level::NearMax: snprintf(b, sizeof(b), "%s %.1f %s is close to the maximum %.1f %s", L.name, r.value, L.unit, L.max, L.unit); break;
    case Level::NotConnected: snprintf(b, sizeof(b), "No valid reading from the %s sensor", L.name); break;
    default: b[0] = '\0';
  }
  return String(b);
}

// Builds the ordered suggestion list for the current snapshot.
uint8_t buildSuggestions(const Snapshot& s, const char* out[], uint8_t maxN) {
  uint8_t n = 0;
  auto add = [&](const char* t) {
    if (!t || !*t || n >= maxN) return;
    for (uint8_t k = 0; k < n; k++) if (!strcmp(out[k], t)) return;   // no duplicates
    out[n++] = t;
  };
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) if (isAlert(s.level[i]))   add(suggestionFor(i, s.level[i]));
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) if (isWarning(s.level[i])) add(suggestionFor(i, s.level[i]));
  if (s.status == Status::Wait)  add("Keep the setup still and wait for the readings to settle");
  if (s.status == Status::Ready) add("Dip the strip, wait the reaction time, then capture the image");
  return n;
}

// ---------------------------------------------------------------------------
// Event log (printed only when a sensor's level changes)
// ---------------------------------------------------------------------------
void logTransitions(const Snapshot& s) {
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    const Level now = s.level[i], before = prevLevel[i];
    if (now == before) continue;
    if (isAlert(now)) {
      alertEvents++;
      Serial.printf(">>> ALERT   : %s\n", alertTitle(i, now));
    } else if (isWarning(now)) {
      Serial.printf(">>> CAUTION : %s\n", detailFor(i, s.r[i], now).c_str());
    } else if (isAlert(before) || isWarning(before)) {
      Serial.printf(">>> CLEARED : %s back to normal (%.1f %s)\n", limits[i].name, s.r[i].value, limits[i].unit);
    }
  }
}

// ---------------------------------------------------------------------------
// Serial report
// ---------------------------------------------------------------------------
void line(char c) { for (int i = 0; i < 70; i++) Serial.print(c); Serial.println(); }

void printReport(const Snapshot& s) {
  const uint32_t t = s.uptimeS;
  Serial.println();
  line('=');
  Serial.printf(" CHROMAVERDICT   Reading #%lu   %02lu:%02lu:%02lu\n", (unsigned long)s.sample,
                (unsigned long)(t / 3600), (unsigned long)(t / 60 % 60), (unsigned long)(t % 60));
  line('=');
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    const SensorLimit& L = limits[i];
    char val[16];
    if (s.r[i].ok) snprintf(val, sizeof(val), "%7.1f %-4s", s.r[i].value, L.unit);
    else           snprintf(val, sizeof(val), "%7s %-4s", "---", L.unit);
    Serial.printf(" %-12s %s  %-13s %-8s (limit %.0f - %.0f)\n", L.name, val, levelText(s.level[i]),
                  trendText(s.trend[i]), L.min, L.max);
  }
  line('-');
  Serial.printf(" STATUS : %s\n          %s\n", statusText(s.status), statusMeaning(s.status));
  if (s.status == Status::Wait)
    Serial.printf("          Stable for %lu of %lu s\n", (unsigned long)s.stableS,
                  (unsigned long)Config::STABLE_NEEDED_S);

  if (s.alerts) {
    Serial.println(F(" ALERTS :"));
    for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
      if (!isAlert(s.level[i])) continue;
      Serial.printf("   ! %s\n", alertTitle(i, s.level[i]));
      if (s.level[i] != Level::NotConnected) Serial.printf("     %s\n", detailFor(i, s.r[i], s.level[i]).c_str());
    }
  }
  if (s.warnings) {
    Serial.println(F(" CAUTION :"));
    for (uint8_t i = 0; i < SENSOR_COUNT; i++)
      if (isWarning(s.level[i])) Serial.printf("   ~ %s\n", detailFor(i, s.r[i], s.level[i]).c_str());
  }

  const char* sug[6];
  const uint8_t n = buildSuggestions(s, sug, 6);
  if (n) {
    Serial.println(F(" SUGGESTIONS :"));
    for (uint8_t k = 0; k < n; k++) Serial.printf("   %u. %s\n", k + 1, sug[k]);
  }
  line('=');
}

void printLimits() {
  Serial.println(F("\n------------------- LIMITS (saved in flash) -------------------"));
  Serial.println(F(" SENSOR        MIN       MAX     CAUTION BAND   UNIT"));
  for (uint8_t i = 0; i < SENSOR_COUNT; i++)
    Serial.printf(" %-12s %7.1f   %7.1f     %7.1f      %s\n", limits[i].name, limits[i].min,
                  limits[i].max, limits[i].warnBand, limits[i].unit);
  Serial.println(F(" Change: set <light|temp|hum> <min|max|band> <value>   e.g. set temp max 30"));
  Serial.println(F("---------------------------------------------------------------"));
}

const char* resetReasonText() {
  switch (esp_reset_reason()) {
    case ESP_RST_POWERON:  return "power on";
    case ESP_RST_SW:       return "software restart";
    case ESP_RST_PANIC:    return "crash (panic)";
    case ESP_RST_TASK_WDT:
    case ESP_RST_INT_WDT:
    case ESP_RST_WDT:      return "watchdog";
    case ESP_RST_BROWNOUT: return "brown-out (power dip)";
    case ESP_RST_EXT:      return "reset button";
    default:               return "other";
  }
}

void printSystem() {
  Serial.println(F("\n------------------- SYSTEM -------------------"));
  if (light.connected()) Serial.printf(" Light sensor (BH1750)  : connected at 0x%02X\n", light.address());
  else                   Serial.println(F(" Light sensor (BH1750)  : NOT CONNECTED"));
  Serial.printf(" Temp/humidity (DHT11)  : %s\n", climate.connected() ? "connected" : "NOT CONNECTED");
  if (wifiUp) Serial.printf(" Wi-Fi dashboard        : \"%s\" -> http://%s (%u device(s))\n", Config::WIFI_SSID,
                            WiFi.softAPIP().toString().c_str(), WiFi.softAPgetStationNum());
  Serial.printf(" Alerts since start     : %lu\n", (unsigned long)alertEvents);
  Serial.printf(" Last restart reason    : %s\n", resetReasonText());
  Serial.printf(" Uptime / free memory   : %lus / %u bytes\n", (unsigned long)(millis() / 1000),
                (unsigned)ESP.getFreeHeap());
  Serial.println(F("----------------------------------------------"));
}

void printHelp() {
  Serial.println(F("\nCommands:  l = limits    s = system status    r = reconnect light sensor    h = help"));
  Serial.println(F("           set <light|temp|hum> <min|max|band> <value>     reset = default limits"));
}

// ---------------------------------------------------------------------------
// Serial commands
// ---------------------------------------------------------------------------
void handleCommand(String cmd) {
  cmd.trim();
  cmd.toLowerCase();
  if (cmd.isEmpty()) return;
  if (cmd.startsWith("set ")) {
    char sensor[12] = {0}, field[8] = {0};
    float value = NAN;
    String msg;
    if (sscanf(cmd.c_str(), "set %11s %7s %f", sensor, field, &value) != 3)
      Serial.println(F("[ERR] Usage: set <light|temp|hum> <min|max|band> <value>"));
    else if (changeLimit(sensor, field, value, msg)) { Serial.println("[OK] " + msg); printLimits(); }
    else Serial.println("[ERR] " + msg);
    return;
  }
  if (cmd == "reset") { resetLimits(); Serial.println(F("[OK] Default limits restored")); printLimits(); return; }
  switch (cmd[0]) {
    case 'l': printLimits(); break;
    case 's': printSystem(); break;
    case 'r': Serial.println(F("[..] Reconnecting light sensor...")); if (!light.connect()) Serial.println(F("[ERR] Light sensor not found - check wiring")); break;
    case 'h': case '?': printHelp(); break;
    default:  Serial.println(F("[ERR] Unknown command - type h for help"));
  }
}

void readSerial() {
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\n' || c == '\r') { if (cmdBuffer.length()) handleCommand(cmdBuffer); cmdBuffer = ""; }
    else if (cmdBuffer.length() < 64) cmdBuffer += c;
  }
}

// ---------------------------------------------------------------------------
// JSON for the dashboard
// ---------------------------------------------------------------------------
void jsonEsc(String& o, const char* s) {
  for (; *s; s++) { if (*s == '"' || *s == '\\') o += '\\'; o += *s; }
}
void jsonNum(String& o, float v) { if (isnan(v)) o += "null"; else o += String(v, 1); }

String buildJson() {
  const Snapshot& s = snap;
  String o;
  o.reserve(4096);
  o += "{\"sample\":" + String(s.sample) + ",\"uptime_s\":" + String(s.uptimeS);
  o += ",\"status\":\""; o += statusText(s.status);
  o += "\",\"meaning\":\""; o += statusMeaning(s.status);
  o += "\",\"stable_s\":" + String(s.stableS) + ",\"stable_needed_s\":" + String(Config::STABLE_NEEDED_S);
  o += ",\"sensors\":[";
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    const SensorLimit& L = limits[i];
    if (i) o += ",";
    o += "{\"name\":\""; o += L.name; o += "\",\"unit\":\""; o += L.unit; o += "\",\"value\":";
    jsonNum(o, s.r[i].ok ? s.r[i].value : NAN);
    o += ",\"level\":\""; o += levelText(s.level[i]);
    o += "\",\"trend\":\""; o += trendText(s.trend[i]);
    o += "\",\"min\":" + String(L.min, 1) + ",\"max\":" + String(L.max, 1) + ",\"band\":" + String(L.warnBand, 1);
    o += ",\"history\":[";
    for (uint8_t k = 0; k < history.count(); k++) { if (k) o += ","; jsonNum(o, history.at(i, k)); }
    o += "]}";
  }
  o += "],\"alerts\":[";
  bool first = true;
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    const Level l = s.level[i];
    if (!isAlert(l) && !isWarning(l)) continue;
    if (!first) o += ",";
    first = false;
    o += "{\"type\":\""; o += isAlert(l) ? "alert" : "caution";
    o += "\",\"title\":\""; jsonEsc(o, isAlert(l) ? alertTitle(i, l) : "CLOSE TO LIMIT");
    o += "\",\"detail\":\""; jsonEsc(o, detailFor(i, s.r[i], l).c_str()); o += "\"}";
  }
  o += "],\"suggestions\":[";
  const char* sug[6];
  const uint8_t n = buildSuggestions(s, sug, 6);
  for (uint8_t k = 0; k < n; k++) { if (k) o += ","; o += "\""; jsonEsc(o, sug[k]); o += "\""; }
  o += "]}";
  return o;
}

// ---------------------------------------------------------------------------
// Wi-Fi dashboard
// ---------------------------------------------------------------------------
void setupWeb() {
  if (!Config::WIFI_ENABLED) return;
  WiFi.mode(WIFI_AP);
  wifiUp = WiFi.softAP(Config::WIFI_SSID, Config::WIFI_PASSWORD);
  if (!wifiUp) { Serial.println(F("[WARN] Wi-Fi hotspot could not start - dashboard disabled")); return; }

  server.on("/", HTTP_GET, [] { server.send_P(200, "text/html", INDEX_HTML); });
  server.on("/api/data", HTTP_GET, [] {
    server.sendHeader("Cache-Control", "no-store");
    server.send(200, "application/json", buildJson());
  });
  server.on("/api/set", HTTP_GET, [] {
    String msg;
    const bool ok = changeLimit(server.arg("sensor"), server.arg("field"),
                                server.hasArg("value") && server.arg("value").length()
                                    ? server.arg("value").toFloat() : NAN, msg);
    Serial.println(String(ok ? "[OK] (web) " : "[ERR] (web) ") + msg);
    server.send(ok ? 200 : 400, "text/plain", msg);
  });
  server.on("/api/reset", HTTP_GET, [] {
    resetLimits();
    Serial.println(F("[OK] (web) Default limits restored"));
    server.send(200, "text/plain", "Default limits restored (saved)");
  });
  server.onNotFound([] { server.send(404, "text/plain", "Not found"); });
  server.begin();
  Serial.printf("[OK] Dashboard: connect to Wi-Fi \"%s\" (password %s) and open http://%s\n",
                Config::WIFI_SSID, Config::WIFI_PASSWORD, WiFi.softAPIP().toString().c_str());
}

// ---------------------------------------------------------------------------
// Status LED: fast blink = NOT READY, slow blink = CAUTION/WAIT, solid = READY
// ---------------------------------------------------------------------------
void updateLed(uint32_t now) {
  bool on;
  switch (snap.status) {
    case Status::Ready:    on = true; break;
    case Status::NotReady: on = (now / 200) % 2; break;
    default:               on = (now / 1000) % 2; break;
  }
  digitalWrite(Config::STATUS_LED_PIN, on);
}

// ---------------------------------------------------------------------------
// Measurement cycle
// ---------------------------------------------------------------------------
void measure() {
  const uint32_t now = millis();
  Snapshot s;
  s.sample  = ++sampleCount;
  s.uptimeS = now / 1000;

  s.r[IDX_LIGHT] = light.read(now);
  climate.read(s.r[IDX_TEMP], s.r[IDX_HUM]);
  history.push(s.r);

  bool allStable = true;
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) {
    s.level[i] = classify(s.r[i], limits[i], prevLevel[i]);
    s.trend[i] = computeTrend(i);
    if (isAlert(s.level[i]))   s.alerts++;
    if (isWarning(s.level[i])) s.warnings++;
    if (s.trend[i] != Trend::Stable) allStable = false;
  }

  stableMs  = (allStable && !s.alerts) ? stableMs + Config::SAMPLE_INTERVAL_MS : 0;
  s.stableS = stableMs / 1000;
  if (s.alerts)                                  s.status = Status::NotReady;
  else if (s.stableS < Config::STABLE_NEEDED_S)  s.status = Status::Wait;
  else if (s.warnings)                           s.status = Status::Caution;
  else                                           s.status = Status::Ready;

  logTransitions(s);
  for (uint8_t i = 0; i < SENSOR_COUNT; i++) prevLevel[i] = s.level[i];
  snap = s;
  printReport(snap);
}

// ---------------------------------------------------------------------------
// Setup / loop
// ---------------------------------------------------------------------------
void setupWatchdog() {
  esp_task_wdt_config_t cfg = {};
  cfg.timeout_ms     = Config::WATCHDOG_MS;
  cfg.idle_core_mask = 0;
  cfg.trigger_panic  = true;
  if (esp_task_wdt_reconfigure(&cfg) != ESP_OK) esp_task_wdt_init(&cfg);
  esp_task_wdt_add(NULL);   // watch the loop task
}

void setup() {
  Serial.begin(115200);
  delay(800);
  esp_log_level_set("i2c.master", ESP_LOG_NONE);
  pinMode(Config::STATUS_LED_PIN, OUTPUT);

  Serial.println(F("\n=============================================================="));
  Serial.println(F("  CHROMAVERDICT - Test Environment Monitor (v5)"));
  Serial.println(F("  Light (BH1750) + Temperature & Humidity (DHT11)"));
  Serial.println(F("=============================================================="));
  Serial.printf("[..] Last restart: %s\n", resetReasonText());

  loadLimits();
  Wire.begin(Config::I2C_SDA_PIN, Config::I2C_SCL_PIN);
  Wire.setTimeOut(50);
  light.begin();
  if (!light.connected()) Serial.println(F("[WARN] Light sensor not connected - will keep retrying"));
  climate.begin();

  setupWeb();
  setupWatchdog();
  printLimits();
  printHelp();
  lastSample = millis() - Config::SAMPLE_INTERVAL_MS;   // first reading immediately
}

void loop() {
  esp_task_wdt_reset();
  readSerial();
  if (wifiUp) server.handleClient();
  const uint32_t now = millis();
  if (now - lastSample >= Config::SAMPLE_INTERVAL_MS) {
    lastSample = now;
    measure();
  }
  updateLed(now);
}
