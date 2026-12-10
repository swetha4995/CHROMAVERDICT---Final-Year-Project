// Analytics computed in the browser from the readings already loaded.
import { SENSORS } from '../config';
import { limitsFor } from './format';

const FORECAST_WINDOW_MS = 10 * 60 * 1000; // fit the trend on the last 10 minutes
const MIN_POINTS = 8;
const MIN_SPAN_S = 60;

/** Least-squares line through (x, y). Returns slope, intercept and r². */
function fitLine(points) {
  const n = points.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of points) { sx += x; sy += y; sxx += x * x; sxy += x * y; syy += y * y; }
  const den = n * sxx - sx * sx;
  if (den === 0) return null;
  const slope = (n * sxy - sx * sy) / den;
  const intercept = (sy - slope * sx) / n;
  const ssTot = syy - (sy * sy) / n;
  const ssRes = points.reduce((a, [x, y]) => a + (y - (slope * x + intercept)) ** 2, 0);
  return { slope, intercept, r2: ssTot > 0 ? Math.max(0, 1 - ssRes / ssTot) : 1 };
}

/**
 * Forecast for one sensor: rate of change per minute and, if the value is moving
 * towards a limit, the estimated minutes until it crosses it.
 */
export function forecastSensor(readings, sensor, device) {
  const latest = readings[0];
  if (!latest) return { state: 'nodata' };
  const t0 = Date.parse(latest.created_at);
  const pts = [];
  for (const r of readings) {
    const t = Date.parse(r.created_at);
    if (t0 - t > FORECAST_WINDOW_MS) break;
    const v = r[sensor.field];
    if (v !== null && v !== undefined) pts.push([(t - t0) / 1000, Number(v)]);
  }
  if (pts.length < MIN_POINTS || -pts[pts.length - 1][0] < MIN_SPAN_S) return { state: 'learning', points: pts.length };

  const fit = fitLine(pts);
  if (!fit) return { state: 'learning', points: pts.length };
  const { min, max } = limitsFor(sensor, device);
  const now = fit.intercept;                // fitted value at the latest reading
  const perMin = fit.slope * 60;
  const span = max - min;
  // Ignore changes smaller than 0.2 % of the allowed range per minute, or weak fits.
  const flat = Math.abs(perMin) < span * 0.002 || fit.r2 < 0.25;
  const base = { perMin, r2: fit.r2, current: Number(latest[sensor.field]), min, max, points: pts.length };

  if (base.current < min || base.current > max) return { ...base, state: 'outside' };
  if (flat) return { ...base, state: 'stable' };
  const target = perMin > 0 ? max : min;
  const eta = (target - now) / perMin;      // minutes
  if (!Number.isFinite(eta) || eta < 0) return { ...base, state: 'stable' };
  return { ...base, state: eta <= 60 ? 'approaching' : 'drifting', eta, target, rising: perMin > 0 };
}

/** Mean, standard deviation and range of a sensor over the loaded readings. */
export function sensorStats(readings, sensor) {
  const vals = readings.map((r) => r[sensor.field]).filter((v) => v !== null && v !== undefined).map(Number);
  if (vals.length < 2) return null;
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, v) => a + (v - mean) ** 2, 0) / (vals.length - 1));
  return { mean, sd, min: Math.min(...vals), max: Math.max(...vals), n: vals.length };
}

/** Share of readings in each overall status, oldest-to-newest independent. */
export function statusShare(readings) {
  const order = ['OPTIMAL', 'SUITABLE (DEMO)', 'CAUTION', 'NOT SUITABLE'];
  const counts = Object.fromEntries(order.map((k) => [k, 0]));
  for (const r of readings) if (r.overall in counts) counts[r.overall] += 1;
  const total = readings.length || 1;
  return order.map((k) => ({ key: k, count: counts[k], pct: (counts[k] / total) * 100 }));
}

/** How much of the data is from real sensors vs simulated / held values. */
export function dataQuality(readings) {
  const c = { REAL: 0, SIM: 0, HOLD: 0, MISSING: 0 };
  for (const r of readings) {
    for (const s of SENSORS) {
      const src = r[s.source];
      if (src === 'REAL' || src === 'SIM' || src === 'HOLD') c[src] += 1;
      else c.MISSING += 1;
    }
  }
  const total = Object.values(c).reduce((a, b) => a + b, 0) || 1;
  return Object.entries(c).map(([key, count]) => ({ key, count, pct: (count / total) * 100 }));
}

/**
 * Readiness score 0-100 for the latest reading: how far each value sits from its
 * nearest limit, relative to the allowed range (centre of range = 100).
 */
export function readinessScore(latest, device) {
  if (!latest) return null;
  let sum = 0, n = 0;
  for (const s of SENSORS) {
    const v = latest[s.field];
    if (v === null || v === undefined) continue;
    const { min, max } = limitsFor(s, device);
    const half = (max - min) / 2;
    const dist = Math.min(Number(v) - min, max - Number(v));
    sum += Math.max(0, Math.min(1, dist / half)); n += 1;
  }
  return n ? Math.round((sum / n) * 100) : null;
}
