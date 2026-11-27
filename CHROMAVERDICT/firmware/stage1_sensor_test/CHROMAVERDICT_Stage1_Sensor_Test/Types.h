// CHROMAVERDICT - shared data types for the Stage 1 monitor.
// Kept in a header so the Arduino preprocessor sees them before any
// auto-generated function prototypes.
#pragma once
#include <Arduino.h>
#include <math.h>

// ---------------------------------------------------------------------------
// Where a value came from
// ---------------------------------------------------------------------------
enum class Source : uint8_t { Real, Held, Simulated, Missing };

inline const char* sourceTag(Source s) {
  switch (s) {
    case Source::Real:      return "REAL";
    case Source::Held:      return "HOLD";
    case Source::Simulated: return "SIM";
    default:                return "N/A";
  }
}

struct Measurement {
  float  value  = NAN;
  Source source = Source::Missing;
  bool valid() const { return source != Source::Missing && !isnan(value); }
};

// ---------------------------------------------------------------------------
// Per-sensor threshold level
//
//   AlertLow | WarnLow |        Ok         | WarnHigh | AlertHigh
//  ---------min-------min+band-------max-band-------max----------->
// ---------------------------------------------------------------------------
enum class Level : uint8_t { Ok, WarnLow, WarnHigh, AlertLow, AlertHigh, NoData };

inline const char* levelText(Level l) {
  switch (l) {
    case Level::Ok:        return "OK";
    case Level::WarnLow:   return "WARN-LOW";
    case Level::WarnHigh:  return "WARN-HIGH";
    case Level::AlertLow:  return "ALERT-LOW";
    case Level::AlertHigh: return "ALERT-HIGH";
    default:               return "NO DATA";
  }
}
inline bool isAlert(Level l) {
  return l == Level::AlertLow || l == Level::AlertHigh || l == Level::NoData;
}
inline bool isWarning(Level l) { return l == Level::WarnLow || l == Level::WarnHigh; }

// Separate minimum and maximum limit for one sensor, plus the alert texts.
struct SensorLimit {
  const char* name;        // "Light"
  const char* unit;        // "lux"
  float       min;         // below this  -> ALERT-LOW
  float       max;         // above this  -> ALERT-HIGH
  float       warnBand;    // within this distance of a limit -> WARNING
  const char* lowAlert;    // message when below min
  const char* highAlert;   // message when above max
  const char* lowAction;   // what the user should do (low)
  const char* highAction;  // what the user should do (high)
};

// ---------------------------------------------------------------------------
// Overall status after each measurement
// ---------------------------------------------------------------------------
enum class Overall : uint8_t { Optimal, Demo, Caution, NotSuitable };

inline const char* overallText(Overall o) {
  switch (o) {
    case Overall::Optimal: return "OPTIMAL";
    case Overall::Demo:    return "SUITABLE (DEMO)";
    case Overall::Caution: return "CAUTION";
    default:               return "NOT SUITABLE";
  }
}
inline const char* overallMeaning(Overall o) {
  switch (o) {
    case Overall::Optimal: return "All conditions within limits - ready to read the test strip";
    case Overall::Demo:    return "Within limits, but some values are simulated/held - demo only";
    case Overall::Caution: return "A value is close to its limit - result may be less reliable";
    default:               return "One or more limits exceeded - fix alerts before testing";
  }
}

constexpr uint8_t SENSOR_COUNT = 3;   // 0 = light, 1 = temperature, 2 = humidity

struct Evaluation {
  Level   level[SENSOR_COUNT];
  Overall overall;
  uint8_t alerts = 0, warnings = 0;
  uint8_t real = 0, held = 0, simulated = 0, missing = 0;
};

enum class OutputMode : uint8_t { Table, Csv, Json };
