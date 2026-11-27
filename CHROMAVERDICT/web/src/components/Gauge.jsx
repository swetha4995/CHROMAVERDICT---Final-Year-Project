import { useEffect, useId, useMemo } from 'react';
import { motion, useSpring, useTransform } from 'framer-motion';

const START = -135;
const SWEEP = 270;
const CX = 100;
const CY = 100;
const R = 78;

function point(angleDeg, r = R) {
  const a = (angleDeg * Math.PI) / 180;
  return [CX + r * Math.sin(a), CY - r * Math.cos(a)];
}

function arcPath(a0, a1, r = R) {
  const end = Math.max(a1, a0 + 0.01);
  const [x0, y0] = point(a0, r);
  const [x1, y1] = point(end, r);
  const large = end - a0 > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/**
 * 270° gauge with coloured limit zones:
 *   alert | warn | ok | warn | alert
 * and a spring-animated value arc + marker.
 */
export default function Gauge({ value, min, max, band, color, floor, ceil }) {
  const gid = useId().replace(/:/g, '');
  const { lo, hi } = useMemo(() => {
    const span = Math.max(max - min, 1);
    let l = min - span * 0.35;
    let h = max + span * 0.35;
    if (floor !== undefined) l = Math.max(l, floor);
    if (ceil !== undefined) h = Math.min(h, ceil);
    return { lo: l, hi: h };
  }, [min, max, floor, ceil]);

  const toAngle = (v) => START + SWEEP * Math.min(1, Math.max(0, (v - lo) / (hi - lo)));

  const zones = useMemo(() => [
    { from: lo, to: min, cls: 'zone-alert' },
    { from: min, to: min + band, cls: 'zone-warn' },
    { from: min + band, to: max - band, cls: 'zone-ok' },
    { from: max - band, to: max, cls: 'zone-warn' },
    { from: max, to: hi, cls: 'zone-alert' },
  ].filter((z) => z.to > z.from), [lo, hi, min, max, band]);

  const angle = useSpring(START, { stiffness: 70, damping: 16, mass: 0.9 });
  useEffect(() => {
    angle.set(Number.isFinite(value) ? toAngle(value) : START);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, lo, hi]);

  const valuePath = useTransform(angle, (a) => arcPath(START, a, R - 14));
  const mx = useTransform(angle, (a) => point(a)[0]);
  const my = useTransform(angle, (a) => point(a)[1]);

  const tick = (v) => {
    const [x, y] = point(toAngle(v), R + 15);
    return { x, y };
  };
  const tMin = tick(min);
  const tMax = tick(max);

  return (
    <svg viewBox="0 0 200 178" className="gauge" role="img"
         aria-label={`Value ${value ?? 'unknown'}, limits ${min} to ${max}`}>
      <defs>
        <linearGradient id={`g-${gid}`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor={color} stopOpacity="0.25" />
          <stop offset="1" stopColor={color} stopOpacity="1" />
        </linearGradient>
        <filter id={`glow-${gid}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3.2" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>

      {/* background track */}
      <path d={arcPath(START, START + SWEEP, R - 14)} className="gauge-track" />

      {/* limit zones */}
      {zones.map((z) => (
        <path key={`${z.cls}-${z.from}`} d={arcPath(toAngle(z.from) + 0.6, toAngle(z.to) - 0.6)}
              className={`gauge-zone ${z.cls}`} />
      ))}

      {/* value arc */}
      <motion.path d={valuePath} stroke={`url(#g-${gid})`} className="gauge-value"
                   filter={`url(#glow-${gid})`} />

      {/* marker */}
      <motion.circle cx={mx} cy={my} r="7" fill="#0b1220" stroke={color} strokeWidth="3.5"
                     filter={`url(#glow-${gid})`} />

      {/* limit labels */}
      <text x={tMin.x} y={tMin.y} className="gauge-tick" textAnchor="middle">{min}</text>
      <text x={tMax.x} y={tMax.y} className="gauge-tick" textAnchor="middle">{max}</text>
    </svg>
  );
}
