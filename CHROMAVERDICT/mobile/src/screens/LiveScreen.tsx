import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Card, Chip, H, Screen, Sparkline, T } from '../components/ui';
import { useLiveReadings } from '../hooks/useLiveReadings';
import { fetchLimits } from '../services/readings';
import { DEFAULT_LIMITS, SENSORS, forecast, levelOf, mergeLimits, readiness, type Forecast, type Key, type Level } from '../lib/conditions';
import { C } from '../theme';
import type { LuxSource, Overall, Reading } from '../types';

const fmt = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? '—' : v.toFixed(d));
const srcTone = (s: LuxSource | null | undefined) => (s === 'REAL' ? 'ok' : s ? 'bad' : 'warn') as 'ok' | 'warn' | 'bad';
const srcLabel = (s: LuxSource | null | undefined) =>
  s === 'SIM' ? 'SIM — simulated, not a measurement' : s === 'HOLD' ? 'HOLD — not live' : s === 'REAL' ? 'REAL SENSOR' : 'SOURCE UNKNOWN';
const levelTone = (l: Level) => (l === 'OK' ? 'ok' : l.startsWith('WARN') ? 'warn' : 'bad') as 'ok' | 'warn' | 'bad';
const OVERALL: Record<Overall, { tone: 'ok' | 'warn' | 'bad' | 'info'; title: string; text: string }> = {
  'OPTIMAL': { tone: 'ok', title: 'OPTIMAL', text: 'All conditions within limits. Ready to photograph the strip.' },
  'SUITABLE (DEMO)': { tone: 'info', title: 'SUITABLE (DEMO)', text: 'Within limits, but some values are simulated. Demo only.' },
  'CAUTION': { tone: 'warn', title: 'CAUTION', text: 'A value is close to its limit. The result may be less reliable.' },
  'NOT SUITABLE': { tone: 'bad', title: 'NOT SUITABLE', text: 'A limit is exceeded. Fix the alerts before testing.' },
};
const SOURCE: Record<Key, (r: Reading) => LuxSource | null | undefined> =
  { temp: (r) => r.tempSource, hum: (r) => r.humSource, lux: (r) => r.luxSource };

function forecastText(f: Forecast, unit: string, l: { min: number; max: number }) {
  switch (f.state) {
    case 'learning': return { tone: C.muted, text: `Learning the trend (${f.points} readings)` };
    case 'outside': return { tone: C.bad, text: `Outside ${l.min}–${l.max} ${unit} now` };
    case 'stable': return { tone: C.ok, text: 'Stable — no limit crossing expected' };
    default: {
      const eta = f.eta < 1 ? 'under a minute' : f.eta < 60 ? `~${Math.round(f.eta)} min` : `~${(f.eta / 60).toFixed(1)} h`;
      return { tone: f.state === 'approaching' ? C.warn : C.ok, text: `${f.rising ? 'Rising' : 'Falling'} — reaches ${f.target} ${unit} in ${eta}` };
    }
  }
}

export default function LiveScreen() {
  const { rows, latest, ageS, stale, conn, error, stats } = useLiveReadings();
  const [limits, setLimits] = useState(DEFAULT_LIMITS);
  useEffect(() => { fetchLimits().then((l) => setLimits(mergeLimits(l))).catch(() => {}); }, []);

  const score = stale ? null : readiness(latest, limits);
  const fc = useMemo(() => Object.fromEntries(SENSORS.map((s) => [s.key, forecast(rows, s.pick, limits[s.key])])) as Record<Key, Forecast>,
    [rows, limits]);
  const ov = latest?.overall ? OVERALL[latest.overall] : null;
  const scoreCol = score === null ? C.muted : score >= 50 ? C.ok : score >= 20 ? C.warn : C.bad;
  const statsBy: Record<Key, typeof stats.temp> = { temp: stats.temp, hum: stats.hum, lux: stats.lux };
  const color: Record<Key, string> = { temp: C.primary, hum: C.secondary, lux: C.warn };

  return (<Screen><ScrollView>
    <H>Live environment</H>
    <Card>
      <Chip label={conn === 'live' ? 'REALTIME CONNECTED' : conn === 'connecting' ? 'CONNECTING' : 'DISCONNECTED'} tone={conn === 'live' ? 'ok' : 'bad'} />
      <T muted>{latest ? `Last update ${latest.time.toLocaleString()} (${ageS?.toFixed(0)} s ago)` : 'Waiting for first reading'}</T>
      {stale && <T style={{ color: C.warn, fontWeight: '700' }}>Data is stale. Values shown are not current. Check that the bridge is running.</T>}
      {error && <T style={{ color: C.bad }}>{error}</T>}
    </Card>

    <Card style={{ borderColor: stale ? C.border : ov ? { ok: C.ok, info: C.primary, warn: C.warn, bad: C.bad }[ov.tone] : C.border }}>
      <T muted>Test conditions</T>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 6 }}>
        <View style={{ flex: 1, paddingRight: 12 }}>
          {stale || !ov ? <Chip label="NO LIVE STATUS" tone="warn" /> : <Chip label={ov.title} tone={ov.tone} />}
          <T style={{ marginTop: 6 }}>{stale || !ov ? 'Start the ESP32 bridge to see whether conditions are suitable.' : ov.text}</T>
        </View>
        <View style={{ alignItems: 'center', minWidth: 76 }}>
          <T style={{ fontSize: 30, fontWeight: '800', color: scoreCol }}>{score ?? '—'}</T>
          <T muted style={{ fontSize: 12 }}>readiness</T>
        </View>
      </View>
      {!stale && latest?.alerts?.length ? latest.alerts.map((a) => <T key={a} style={{ color: C.bad, fontSize: 13 }}>• {a}</T>) : null}
      <View style={{ marginTop: 8 }}>
        <T muted style={{ fontSize: 12 }}>FORECAST (last 10 min trend)</T>
        {SENSORS.map((s) => {
          const f = forecastText(fc[s.key], s.unit, limits[s.key]);
          return <T key={s.key} style={{ fontSize: 13, marginTop: 2 }}><T style={{ fontWeight: '700', fontSize: 13 }}>{s.label}: </T><T style={{ color: f.tone, fontSize: 13 }}>{f.text}</T></T>;
        })}
      </View>
    </Card>

    {SENSORS.map((s) => {
      const v = latest ? s.pick(latest) : null;
      const l = limits[s.key]; const lvl = levelOf(v, l); const st = statsBy[s.key];
      return (
        <Card key={s.key}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <T muted>{s.label}</T>
            {!stale && <Chip label={lvl === 'OK' ? 'WITHIN LIMITS' : lvl} tone={levelTone(lvl)} />}
          </View>
          <T style={{ fontSize: 34, fontWeight: '800', color: stale ? C.muted : C.text }}>
            {stale && v !== null ? `(stale) ${fmt(v, s.dec)}` : fmt(v, s.dec)} <T muted>{s.unit}</T>
          </T>
          <T muted style={{ fontSize: 13 }}>Allowed {l.min} – {l.max} {s.unit}</T>
          {latest && <View style={{ marginVertical: 4 }}><Chip label={srcLabel(SOURCE[s.key](latest))} tone={srcTone(SOURCE[s.key](latest))} /></View>}
          <T muted>{st ? `min ${fmt(st.min, s.dec)}  max ${fmt(st.max, s.dec)}  avg ${fmt(st.avg, s.dec)}` : 'no data'}</T>
          <Sparkline values={rows.map(s.pick).filter((x): x is number => x !== null)} color={color[s.key]} />
        </Card>);
    })}
  </ScrollView></Screen>);
}
