import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Droplets, Minus, Sun, Thermometer, TrendingDown, TrendingUp } from 'lucide-react';
import AnimatedNumber from './AnimatedNumber';
import Gauge from './Gauge';
import Sparkline from './Sparkline';
import { levelOf, limitsFor, toneOfLevel } from '../lib/format';

const ICONS = { lux: Sun, temp: Thermometer, hum: Droplets };

function statusLabel(sensor, level) {
  switch (level) {
    case 'OK': return 'Within limits';
    case 'WARN-LOW': return 'Near minimum';
    case 'WARN-HIGH': return 'Near maximum';
    case 'ALERT-LOW': return sensor.lowAlert;
    case 'ALERT-HIGH': return sensor.highAlert;
    default: return 'No data';
  }
}

export default function SensorCard({ sensor, latest, readings, device, stale, index }) {
  const Icon = ICONS[sensor.key];
  const limits = limitsFor(sensor, device);
  const raw = latest?.[sensor.field];
  const value = raw === null || raw === undefined ? null : Number(raw);
  const level = latest?.[sensor.status] || levelOf(value, limits);
  const tone = stale ? 'idle' : toneOfLevel(level);
  const simulated = latest?.[sensor.source] === 'SIM';

  const history = useMemo(
    () => readings.slice(0, 45).map((r) => Number(r[sensor.field])).reverse(),
    [readings, sensor.field],
  );

  const trend = useMemo(() => {
    const v = readings.slice(0, 12).map((r) => Number(r[sensor.field])).filter(Number.isFinite);
    if (v.length < 6) return 'flat';
    const recent = (v[0] + v[1] + v[2]) / 3;
    const older = v.slice(6).reduce((a, b) => a + b, 0) / v.slice(6).length;
    const diff = recent - older;
    if (Math.abs(diff) < sensor.band * 0.1) return 'flat';
    return diff > 0 ? 'up' : 'down';
  }, [readings, sensor.field, sensor.band]);

  const TrendIcon = trend === 'up' ? TrendingUp : trend === 'down' ? TrendingDown : Minus;

  return (
    <motion.article
      className={`card sensor tone-${tone}`}
      style={{ '--accent': sensor.color, '--accent-glow': sensor.glow }}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.15 + index * 0.08, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      whileHover={{ y: -4 }}
    >
      <header className="sensor-head">
        <div className="sensor-title">
          <span className="sensor-icon"><Icon size={18} /></span>
          <div>
            <h3>{sensor.label}</h3>
            <p className="muted small">Limits {limits.min} – {limits.max} {sensor.unit}</p>
          </div>
        </div>
        {simulated && (
          <span className="chip chip-sim" title="Light channel is running in simulation mode (LIGHT_SIMULATION_ONLY = true in the firmware)">
            simulation mode
          </span>
        )}
      </header>

      <div className="gauge-wrap">
        <Gauge value={value} min={limits.min} max={limits.max} band={limits.band}
               color={sensor.color} floor={sensor.floor} ceil={sensor.ceil} />
        <div className="gauge-readout">
          <AnimatedNumber value={value} decimals={sensor.decimals} className="gauge-number" />
          <span className="gauge-unit">{sensor.unit}</span>
          <span className={`trend trend-${trend}`} title={`Trend: ${trend === 'flat' ? 'stable' : trend === 'up' ? 'rising' : 'falling'}`}>
            <TrendIcon size={14} /> {trend === 'flat' ? 'stable' : trend === 'up' ? 'rising' : 'falling'}
          </span>
        </div>
      </div>

      <div className={`status-chip tone-${tone}`}>
        <span className="dot" />
        {stale ? 'Waiting for device' : statusLabel(sensor, level)}
      </div>

      <Sparkline values={history} color={sensor.color} />
    </motion.article>
  );
}
