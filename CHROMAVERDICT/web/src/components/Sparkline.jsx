import { useId, useMemo } from 'react';
import { motion } from 'framer-motion';

/** Tiny trend line of the most recent values (oldest -> newest). */
export default function Sparkline({ values, color }) {
  const gid = useId().replace(/:/g, '');
  const { line, area } = useMemo(() => {
    const v = values.filter(Number.isFinite);
    if (v.length < 2) return { line: '', area: '' };
    const W = 160; const H = 36; const P = 3;
    const lo = Math.min(...v); const hi = Math.max(...v);
    const span = hi - lo || 1;
    const pts = v.map((y, i) => [
      P + (i / (v.length - 1)) * (W - 2 * P),
      H - P - ((y - lo) / span) * (H - 2 * P),
    ]);
    const l = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    return { line: l, area: `${l} L${pts[pts.length - 1][0].toFixed(1)},${H} L${pts[0][0].toFixed(1)},${H} Z` };
  }, [values]);

  if (!line) return <div className="spark spark-empty">collecting trend…</div>;
  return (
    <svg viewBox="0 0 160 36" className="spark" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={`s-${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.35" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#s-${gid})`} />
      <motion.path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round"
                   strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }}
                   transition={{ duration: 1.2, ease: 'easeOut' }} />
    </svg>
  );
}
