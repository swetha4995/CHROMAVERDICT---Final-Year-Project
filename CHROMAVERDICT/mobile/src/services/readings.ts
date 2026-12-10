import { supabase } from '../lib/supabase';
import { config } from '../config';
import type { Reading, LuxSource, EnvMatch } from '../types';

// Column names of public.readings, as defined in database/schema.sql.
export const READINGS = { table: 'readings', device: 'device_id', time: 'created_at', temp: 'temp_c',
  hum: 'hum_pct', lux: 'lux', luxSource: 'lux_source', tempSource: 'temp_source', humSource: 'hum_source',
  overall: 'overall', alerts: 'alerts' } as const;

type Row = Record<string, unknown>;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const src = (v: unknown) => (['REAL', 'SIM', 'HOLD'].includes(String(v)) ? v : null) as LuxSource | null;
const OVERALLS = ['OPTIMAL', 'SUITABLE (DEMO)', 'CAUTION', 'NOT SUITABLE'];
export const toReading = (r: Row): Reading => ({
  time: new Date(String(r[READINGS.time])), temperatureC: num(r[READINGS.temp]), humidityPct: num(r[READINGS.hum]),
  lux: num(r[READINGS.lux]),
  luxSource: src(r[READINGS.luxSource]), tempSource: src(r[READINGS.tempSource]), humSource: src(r[READINGS.humSource]),
  overall: (OVERALLS.includes(String(r[READINGS.overall])) ? r[READINGS.overall] : null) as Reading['overall'],
  alerts: Array.isArray(r[READINGS.alerts]) ? (r[READINGS.alerts] as unknown[]).map(String) : [],
});

/** Limits the ESP32 last reported (devices.limits); falls back to the firmware defaults. */
export async function fetchLimits() {
  const { data } = await supabase.from('devices').select('limits').eq('device_id', config.deviceId).maybeSingle();
  return (data?.limits ?? {}) as Record<string, { min?: number | null; max?: number | null }>;
}

export async function fetchRecent(limit = 120): Promise<Reading[]> {
  const { data, error } = await supabase.from(READINGS.table).select('*').eq(READINGS.device, config.deviceId)
    .order(READINGS.time, { ascending: false }).limit(limit);
  if (error) throw error;
  return (data ?? []).map(toReading).reverse();
}

let channelSeq = 0;

export function subscribe(onRow: (r: Reading) => void, onStatus: (s: string) => void) {
  // Use a unique channel topic per subscriber so concurrent screens and Fast Refresh never reuse a subscribed channel.
  const topic = `readings-${config.deviceId}-${Date.now()}-${++channelSeq}`;
  const ch = supabase.channel(topic)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: READINGS.table,
      filter: `${READINGS.device}=eq.${config.deviceId}` }, (p) => onRow(toReading(p.new as Row)))
    .subscribe((s) => onStatus(s));
  return () => { void supabase.removeChannel(ch); };
}

/** Nearest reading to the capture time. Never fabricates: no reading => status 'missing'. */
export function matchEnv(captureTime: Date, readings: Reading[], maxS = config.syncWindowS): EnvMatch {
  if (!readings.length) return { status: 'missing', reading: null, deltaS: null, warnings: ['No sensor reading available: environmental record incomplete'] };
  let best = readings[0]!; let bd = Infinity;
  for (const r of readings) { const d = Math.abs(r.time.getTime() - captureTime.getTime()) / 1000; if (d < bd) { bd = d; best = r; } }
  const warnings: string[] = []; const status = bd <= maxS ? 'fresh' : 'stale';
  if (status === 'stale') warnings.push(`Nearest reading is ${bd.toFixed(1)} s from capture (limit ${maxS} s)`);
  if (best.luxSource === 'SIM') warnings.push('Light is SIMULATED: not a measurement');
  if (best.luxSource === 'HOLD') warnings.push('Light is HELD (not live)');
  return { status, reading: best, deltaS: Math.round(bd * 1000) / 1000, warnings };
}
