import { SENSORS } from '../config';

export function fmtValue(v, decimals = 1) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return Number(v).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function fmtAgo(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'never';
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m ago`;
  return `${Math.floor(h / 24)} days ago`;
}

export function fmtClock(iso, seconds = true) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}),
  });
}

export function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

/** Limits for a sensor: live limits reported by the device, else defaults. */
export function limitsFor(sensor, device) {
  const live = device?.limits?.[sensor.key] ?? {};
  const min = Number.isFinite(Number(live.min)) && live.min !== null ? Number(live.min) : sensor.min;
  const max = Number.isFinite(Number(live.max)) && live.max !== null ? Number(live.max) : sensor.max;
  return { min, max, band: sensor.band };
}

/** Level of a value against its limits (mirrors the firmware logic). */
export function levelOf(value, { min, max, band }) {
  if (value === null || value === undefined) return 'NO DATA';
  if (value < min) return 'ALERT-LOW';
  if (value > max) return 'ALERT-HIGH';
  if (value < min + band) return 'WARN-LOW';
  if (value > max - band) return 'WARN-HIGH';
  return 'OK';
}

export function toneOfLevel(level) {
  if (!level || level === 'OK') return 'ok';
  if (level.startsWith('WARN')) return 'warn';
  return 'alert';
}

export function downloadCsv(readings) {
  const cols = ['created_at', 'sample', 'uptime_s', 'lux', 'lux_source', 'lux_status',
    'temp_c', 'temp_source', 'temp_status', 'hum_pct', 'hum_source', 'hum_status', 'overall'];
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [cols.join(',')].concat(
    [...readings].reverse().map((r) => cols.map((c) => esc(r[c])).join(',')),
  );
  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `chromaverdict-readings-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const SENSOR_BY_KEY = Object.fromEntries(SENSORS.map((s) => [s.key, s]));
