// CHROMAVERDICT - shared data types.
// Kept in a header so the Arduino preprocessor sees them before any
// auto-generated function prototypes.
#pragma once
#include <Arduino.h>
#include <math.h>

constexpr uint8_t SENSOR_COUNT = 3;   // 0 = light, 1 = temperature, 2 = humidity

// One sensor value. ok == false means the sensor gave no valid reading.
struct Reading {
  float value = NAN;
  bool  ok    = false;
};

// ---------------------------------------------------------------------------
// Per-sensor level
//
//   TOO LOW | NEAR MIN |          OK          | NEAR MAX | TOO HIGH
//  --------min------min+band-------------max-band-------max--------->
// ---------------------------------------------------------------------------
enum class Level : uint8_t { Ok, NearMin, NearMax, TooLow, TooHigh, NotConnected };

inline const char* levelText(Level l) {
  switch (l) {
    case Level::Ok:      return "OK";
    case Level::NearMin: return "NEAR MIN";
    case Level::NearMax: return "NEAR MAX";
    case Level::TooLow:  return "TOO LOW";
    case Level::TooHigh: return "TOO HIGH";
    default:             return "NOT CONNECTED";
  }
}
inline bool isAlert(Level l) {
  return l == Level::TooLow || l == Level::TooHigh || l == Level::NotConnected;
}
inline bool isWarning(Level l) { return l == Level::NearMin || l == Level::NearMax; }

// Separate minimum and maximum limit for one sensor, plus messages.
struct SensorLimit {
  const char* name;           // "Light"
  const char* unit;           // "lux"
  float       min;            // below  -> TOO LOW alert
  float       max;            // above  -> TOO HIGH alert
  float       warnBand;       // within this distance of a limit -> NEAR MIN/MAX
  const char* lowAlert;       // "LOW BRIGHTNESS - ..."
  const char* highAlert;      // "HIGH BRIGHTNESS - ..."
  const char* lowAction;      // suggestion when low
  const char* highAction;     // suggestion when high
  const char* missingAlert;   // "LIGHT SENSOR NOT CONNECTED"
  const char* missingAction;  // wiring suggestion
};

// ---------------------------------------------------------------------------
// Trend over the last samples
// ---------------------------------------------------------------------------
enum class Trend : uint8_t { Unknown, Rising, Falling, Stable };

inline const char* trendText(Trend t) {
  switch (t) {
    case Trend::Rising:  return "RISING";
    case Trend::Falling: return "FALLING";
    case Trend::Stable:  return "STABLE";
    default:             return "-";
  }
}

// ---------------------------------------------------------------------------
// Overall test status
// ---------------------------------------------------------------------------
enum class Status : uint8_t { Ready, Caution, Wait, NotReady };

inline const char* statusText(Status s) {
  switch (s) {
    case Status::Ready:   return "READY";
    case Status::Caution: return "CAUTION";
    case Status::Wait:    return "WAIT";
    default:              return "NOT READY";
  }
}
inline const char* statusMeaning(Status s) {
  switch (s) {
    case Status::Ready:   return "Conditions are good and stable - you can test the strip now";
    case Status::Caution: return "Within limits but close to a limit - result may be less reliable";
    case Status::Wait:    return "Within limits - waiting for readings to become stable";
    default:              return "Fix the alerts below before testing";
  }
}

// Everything known about the latest measurement (used by Serial + web).
struct Snapshot {
  uint32_t sample  = 0;
  uint32_t uptimeS = 0;
  Reading  r[SENSOR_COUNT];
  Level    level[SENSOR_COUNT] = {Level::NotConnected, Level::NotConnected, Level::NotConnected};
  Trend    trend[SENSOR_COUNT] = {Trend::Unknown, Trend::Unknown, Trend::Unknown};
  uint8_t  alerts = 0, warnings = 0;
  uint32_t stableS = 0;
  Status   status = Status::NotReady;
};
