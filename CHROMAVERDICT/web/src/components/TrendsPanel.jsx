import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Area, AreaChart, CartesianGrid, ReferenceArea, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { SENSORS, WINDOWS } from '../config';
import { fmtValue, limitsFor } from '../lib/format';

function ChartTooltip({ active, payload, sensor }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="chart-tip">
      <p className="muted small">{new Date(p.t).toLocaleString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', day: '2-digit', month: 'short' })}</p>
      <p className="tip-value" style={{ color: sensor.color }}>
        {fmtValue(p.v, sensor.decimals)} <span className="muted">{sensor.unit}</span>
      </p>
      <p className="muted small">{p.samples} reading{p.samples === 1 ? '' : 's'} · {p.alerts} not suitable</p>
    </div>
  );
}

export default function TrendsPanel({ series, seriesLoading, device, windowIdx, setWindowIdx }) {
  const [metric, setMetric] = useState('temp');
  const sensor = SENSORS.find((s) => s.key === metric);
  const { min, max } = limitsFor(sensor, device);
  const win = WINDOWS[windowIdx];

  const data = useMemo(
    () => series.map((b) => ({ t: b.t, v: b[sensor.field] === null ? null : Number(b[sensor.field]), samples: b.samples, alerts: b.alerts })),
    [series, sensor.field],
  );

  const stats = useMemo(() => {
    const vals = data.map((d) => d.v).filter(Number.isFinite);
    const samples = series.reduce((a, b) => a + b.samples, 0);
    const bad = series.reduce((a, b) => a + b.alerts, 0);
    if (!vals.length) return null;
    return {
      avg: vals.reduce((a, b) => a + b, 0) / vals.length,
      min: Math.min(...vals),
      max: Math.max(...vals),
      suitable: samples ? Math.round(((samples - bad) / samples) * 100) : null,
      samples,
    };
  }, [data, series]);

  const domain = useMemo(() => {
    const vals = data.map((d) => d.v).filter(Number.isFinite);
    const lo = Math.min(min, ...(vals.length ? vals : [min]));
    const hi = Math.max(max, ...(vals.length ? vals : [max]));
    const pad = (hi - lo) * 0.12 || 1;
    return [Math.max(sensor.floor ?? -Infinity, Math.floor(lo - pad)), Math.ceil(hi + pad)];
  }, [data, min, max, sensor.floor]);

  const tickFmt = (t) => new Date(t).toLocaleTimeString(undefined, win.minutes <= 60
    ? { hour: '2-digit', minute: '2-digit', second: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' });

  return (
    <motion.section className="card trends" initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3, duration: 0.6 }}>
      <header className="panel-head wrap">
        <h2>History</h2>
        <div className="tabs" role="tablist" aria-label="Sensor">
          {SENSORS.map((s) => (
            <button key={s.key} role="tab" aria-selected={metric === s.key}
              className={`tab ${metric === s.key ? 'active' : ''}`} onClick={() => setMetric(s.key)}>
              {metric === s.key && (
                <motion.span layoutId="tab-pill" className="tab-pill"
                  style={{ background: s.glow }} transition={{ type: 'spring', stiffness: 380, damping: 30 }} />
              )}
              <span className="tab-label">{s.label}</span>
            </button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label="Time window">
          {WINDOWS.map((w, i) => (
            <button key={w.label} className={i === windowIdx ? 'active' : ''} onClick={() => setWindowIdx(i)}>
              {w.label}
            </button>
          ))}
        </div>
      </header>

      <div className="mini-stats">
        <div><span className="muted small">Average</span><b>{stats ? fmtValue(stats.avg, sensor.decimals) : '—'}</b><span className="muted small">{sensor.unit}</span></div>
        <div><span className="muted small">Minimum</span><b>{stats ? fmtValue(stats.min, sensor.decimals) : '—'}</b><span className="muted small">{sensor.unit}</span></div>
        <div><span className="muted small">Maximum</span><b>{stats ? fmtValue(stats.max, sensor.decimals) : '—'}</b><span className="muted small">{sensor.unit}</span></div>
        <div><span className="muted small">Suitable time</span><b>{stats?.suitable ?? '—'}</b><span className="muted small">%</span></div>
      </div>

      <div className="chart-box">
        {data.length < 2 ? (
          <div className="chart-empty">
            <span className="loader" />
            <p className="muted">{seriesLoading ? 'Loading history…' : `Not enough data in the last ${win.label} yet.`}</p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
              <defs>
                <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={sensor.color} stopOpacity={0.45} />
                  <stop offset="100%" stopColor={sensor.color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(148,163,184,.08)" vertical={false} />
              <ReferenceArea y1={min} y2={max} fill="#2ee6a6" fillOpacity={0.05} />
              <ReferenceLine y={min} stroke="#ffb020" strokeDasharray="5 5" strokeOpacity={0.7}
                label={{ value: `min ${min}`, position: 'insideBottomRight', fill: '#ffb020', fontSize: 11 }} />
              <ReferenceLine y={max} stroke="#ff4d6d" strokeDasharray="5 5" strokeOpacity={0.7}
                label={{ value: `max ${max}`, position: 'insideTopRight', fill: '#ff4d6d', fontSize: 11 }} />
              <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']}
                tickFormatter={tickFmt} stroke="rgba(148,163,184,.5)" fontSize={11} tickLine={false} axisLine={false} minTickGap={40} />
              <YAxis domain={domain} stroke="rgba(148,163,184,.5)" fontSize={11} tickLine={false} axisLine={false} width={48} />
              <Tooltip content={<ChartTooltip sensor={sensor} />} cursor={{ stroke: sensor.color, strokeOpacity: 0.35 }} />
              <Area key={metric + windowIdx} type="monotone" dataKey="v" stroke={sensor.color} strokeWidth={2.4}
                fill="url(#trendFill)" connectNulls isAnimationActive animationDuration={900}
                dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#0b1220' }} />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      {series.length > 1 && (
        <div className="timeline" aria-label="Suitability timeline">
          {series.map((b) => {
            const ratio = b.samples ? b.alerts / b.samples : 0;
            return (
              <span key={b.t} className={`tl ${ratio > 0.5 ? 'bad' : ratio > 0 ? 'mixed' : 'good'}`}
                title={`${new Date(b.t).toLocaleTimeString()} · ${b.alerts}/${b.samples} not suitable`} />
            );
          })}
        </div>
      )}
      <p className="muted small legend">
        <span className="lg good" /> suitable <span className="lg mixed" /> partly <span className="lg bad" /> not suitable
        <span className="sep">·</span> shaded band = allowed range
      </p>
    </motion.section>
  );
}
