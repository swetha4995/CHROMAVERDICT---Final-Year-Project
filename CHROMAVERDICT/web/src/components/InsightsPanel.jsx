import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Activity, Clock, Minus, TrendingDown, TrendingUp, TriangleAlert } from 'lucide-react';
import { SENSORS } from '../config';
import { fmtValue } from '../lib/format';
import { dataQuality, forecastSensor, readinessScore, sensorStats, statusShare } from '../lib/analytics';

const STATUS_TONE = { 'OPTIMAL': 'ok', 'SUITABLE (DEMO)': 'demo', 'CAUTION': 'warn', 'NOT SUITABLE': 'alert' };
const STATUS_LABEL = { 'OPTIMAL': 'Optimal', 'SUITABLE (DEMO)': 'Suitable (demo)', 'CAUTION': 'Caution', 'NOT SUITABLE': 'Not suitable' };
const SOURCE_LABEL = { REAL: 'Real sensor', SIM: 'Simulated', HOLD: 'Held', MISSING: 'Missing' };
const SOURCE_TONE = { REAL: 'ok', SIM: 'demo', HOLD: 'warn', MISSING: 'alert' };

function fmtEta(min) {
  if (min < 1) return 'under a minute';
  if (min < 60) return `~${Math.round(min)} min`;
  return `~${(min / 60).toFixed(1)} h`;
}

function ForecastRow({ sensor, f, stats }) {
  let Icon = Minus, tone = 'ok', text;
  const rate = f.perMin !== undefined
    ? `${f.perMin >= 0 ? '+' : ''}${fmtValue(f.perMin, sensor.decimals === 0 ? 1 : 2)} ${sensor.unit}/min` : null;
  switch (f.state) {
    case 'nodata': text = 'No data yet'; tone = 'idle'; break;
    case 'learning': text = `Learning the trend (${f.points ?? 0} readings so far)`; tone = 'idle'; Icon = Clock; break;
    case 'outside': text = `Outside the ${f.min}–${f.max} ${sensor.unit} range now`; tone = 'alert'; Icon = TriangleAlert; break;
    case 'stable': text = 'Stable — no limit crossing expected'; break;
    default:
      Icon = f.rising ? TrendingUp : TrendingDown;
      tone = f.state === 'approaching' ? 'warn' : 'ok';
      text = `${f.rising ? 'Rising' : 'Falling'} — reaches ${f.target} ${sensor.unit} in ${fmtEta(f.eta)}`;
  }
  return (
    <div className={`fc-row tone-${tone}`}>
      <span className="fc-icon" style={{ color: sensor.color }}><Icon size={17} /></span>
      <div className="fc-main">
        <p className="fc-title">{sensor.label}<span className="muted small">{rate ? ` · ${rate}` : ''}</span></p>
        <p className="fc-text">{text}</p>
      </div>
      <div className="fc-stats mono small" title="Average ± standard deviation over the loaded readings">
        {stats ? <>{fmtValue(stats.mean, sensor.decimals)} ± {fmtValue(stats.sd, sensor.decimals === 0 ? 0 : 2)}</> : '—'}
        <span className="muted"> {sensor.unit}</span>
      </div>
    </div>
  );
}

function ShareBar({ items, tones, labels }) {
  return (
    <>
      <div className="share-bar">
        {items.filter((i) => i.count > 0).map((i) => (
          <motion.span key={i.key} className={`share-seg tone-${tones[i.key]}`} title={`${labels[i.key]}: ${i.count}`}
            initial={{ width: 0 }} animate={{ width: `${i.pct}%` }} transition={{ duration: 0.8, ease: 'easeOut' }} />
        ))}
      </div>
      <div className="share-legend small">
        {items.map((i) => (
          <span key={i.key} className={`tone-${tones[i.key]}`}>
            <i className="dot" />{labels[i.key]} <b className="mono">{Math.round(i.pct)}%</b>
          </span>
        ))}
      </div>
    </>
  );
}

export default function InsightsPanel({ readings, latest, device, stale }) {
  const data = useMemo(() => ({
    forecasts: SENSORS.map((s) => forecastSensor(readings, s, device)),
    stats: SENSORS.map((s) => sensorStats(readings, s)),
    share: statusShare(readings),
    quality: dataQuality(readings),
    score: readinessScore(latest, device),
  }), [readings, latest, device]);

  const score = stale ? null : data.score;
  const scoreTone = score === null ? 'idle' : score >= 50 ? 'ok' : score >= 20 ? 'warn' : 'alert';

  return (
    <motion.section className="card insights" initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4, duration: 0.6 }}>
      <header className="panel-head">
        <h2><Activity size={17} className="h-icon" /> Forecast &amp; insights</h2>
        <span className="muted small">last {readings.length} readings</span>
      </header>

      <div className="insights-grid">
        <div className={`readiness tone-${scoreTone}`}>
          <svg viewBox="0 0 120 120" className="readiness-ring" aria-hidden="true">
            <circle cx="60" cy="60" r="50" className="rr-track" />
            <motion.circle cx="60" cy="60" r="50" className="rr-value"
              strokeDasharray={314.16} initial={{ strokeDashoffset: 314.16 }}
              animate={{ strokeDashoffset: 314.16 * (1 - (score ?? 0) / 100) }}
              transition={{ duration: 1, ease: 'easeOut' }} />
          </svg>
          <div className="readiness-val">
            <b>{score ?? '—'}</b>
            <span className="muted small">readiness</span>
          </div>
          <p className="muted small center readiness-note">
            {score === null ? 'Waiting for live data' : 'How centred each value is inside its limits (100 = ideal)'}
          </p>
        </div>

        <div className="fc-list">
          {SENSORS.map((s, i) => <ForecastRow key={s.key} sensor={s} f={data.forecasts[i]} stats={data.stats[i]} />)}
        </div>
      </div>

      <div className="share-block">
        <p className="eyebrow">Time in each status</p>
        <ShareBar items={data.share} tones={STATUS_TONE} labels={STATUS_LABEL} />
      </div>
      <div className="share-block">
        <p className="eyebrow">Data source</p>
        <ShareBar items={data.quality} tones={SOURCE_TONE} labels={SOURCE_LABEL} />
      </div>
    </motion.section>
  );
}
