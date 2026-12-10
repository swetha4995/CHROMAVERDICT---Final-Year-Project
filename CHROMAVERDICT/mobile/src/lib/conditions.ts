// Test-condition analytics for the app (same rules as the ESP32 firmware and the website).
import type { Reading } from '../types';

export type Key = 'temp' | 'hum' | 'lux';
export interface Limit { min: number; max: number; band: number }
export const DEFAULT_LIMITS: Record<Key, Limit> = {
  lux: { min: 300, max: 1500, band: 100 },
  temp: { min: 18, max: 32, band: 2 },
  hum: { min: 30, max: 70, band: 5 },
};
export const SENSORS: { key: Key; label: string; unit: string; dec: number; pick: (r: Reading) => number | null }[] = [
  { key: 'temp', label: 'Temperature', unit: '°C', dec: 1, pick: (r) => r.temperatureC },
  { key: 'hum', label: 'Humidity', unit: '%RH', dec: 1, pick: (r) => r.humidityPct },
  { key: 'lux', label: 'Light', unit: 'lux', dec: 0, pick: (r) => r.lux },
];

export function mergeLimits(live: Record<string, { min?: number | null; max?: number | null }>): Record<Key, Limit> {
  const out = { ...DEFAULT_LIMITS };
  for (const k of Object.keys(out) as Key[]) {
    const l = live?.[k];
    out[k] = { ...out[k],
      min: typeof l?.min === 'number' ? l.min : out[k].min,
      max: typeof l?.max === 'number' ? l.max : out[k].max };
  }
  return out;
}

export type Level = 'OK' | 'WARN-LOW' | 'WARN-HIGH' | 'ALERT-LOW' | 'ALERT-HIGH' | 'NO DATA';
export function levelOf(v: number | null, l: Limit): Level {
  if (v === null) return 'NO DATA';
  if (v < l.min) return 'ALERT-LOW';
  if (v > l.max) return 'ALERT-HIGH';
  if (v < l.min + l.band) return 'WARN-LOW';
  if (v > l.max - l.band) return 'WARN-HIGH';
  return 'OK';
}

/** 0-100: how centred each value sits inside its limits (100 = middle of the range). */
export function readiness(r: Reading | null, limits: Record<Key, Limit>): number | null {
  if (!r) return null;
  let sum = 0, n = 0;
  for (const s of SENSORS) {
    const v = s.pick(r); if (v === null) continue;
    const l = limits[s.key]; const half = (l.max - l.min) / 2;
    sum += Math.max(0, Math.min(1, Math.min(v - l.min, l.max - v) / half)); n++;
  }
  return n ? Math.round((sum / n) * 100) : null;
}

export type Forecast =
  | { state: 'learning'; points: number }
  | { state: 'outside' | 'stable'; perMin: number }
  | { state: 'approaching' | 'drifting'; perMin: number; eta: number; target: number; rising: boolean };

/** Least-squares trend over the last 10 minutes and minutes until the value crosses a limit. */
export function forecast(rows: Reading[], pick: (r: Reading) => number | null, l: Limit): Forecast {
  const last = rows[rows.length - 1];
  if (!last) return { state: 'learning', points: 0 };
  const t0 = last.time.getTime();
  const pts: [number, number][] = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]!; const dt = (r.time.getTime() - t0) / 1000;
    if (dt < -600) break;
    const v = pick(r); if (v !== null) pts.push([dt, v]);
  }
  if (pts.length < 8 || -pts[pts.length - 1]![0] < 60) return { state: 'learning', points: pts.length };
  const n = pts.length; let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of pts) { sx += x; sy += y; sxx += x * x; sxy += x * y; syy += y * y; }
  const den = n * sxx - sx * sx; if (den === 0) return { state: 'learning', points: n };
  const slope = (n * sxy - sx * sy) / den, icpt = (sy - slope * sx) / n;
  const ssTot = syy - (sy * sy) / n;
  const ssRes = pts.reduce((a, [x, y]) => a + (y - (slope * x + icpt)) ** 2, 0);
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 1;
  const perMin = slope * 60; const cur = pick(last);
  if (cur !== null && (cur < l.min || cur > l.max)) return { state: 'outside', perMin };
  if (Math.abs(perMin) < (l.max - l.min) * 0.002 || r2 < 0.25) return { state: 'stable', perMin };
  const target = perMin > 0 ? l.max : l.min; const eta = (target - icpt) / perMin;
  if (!Number.isFinite(eta) || eta < 0) return { state: 'stable', perMin };
  return { state: eta <= 60 ? 'approaching' : 'drifting', perMin, eta, target, rising: perMin > 0 };
}
