import { AnimatePresence, motion } from 'framer-motion';
import { CircleCheck, OctagonAlert, TriangleAlert } from 'lucide-react';
import { SENSORS } from '../config';
import { fmtValue, limitsFor } from '../lib/format';

function buildItems(latest, device) {
  if (!latest) return [];
  const items = [];
  for (const s of SENSORS) {
    const level = latest[s.status];
    if (!level || level === 'OK') continue;
    const value = latest[s.field];
    const { min, max } = limitsFor(s, device);
    const low = level.endsWith('LOW');
    if (level === 'NO DATA') {
      items.push({ id: `${s.key}-nodata`, severity: 'alert', title: `${s.label}: no data`,
        detail: 'The sensor is not responding.', action: 'Check the sensor wiring on the ESP32.' });
    } else if (level.startsWith('ALERT')) {
      items.push({ id: `${s.key}-${level}`, severity: 'alert',
        title: low ? s.lowAlert : s.highAlert,
        detail: `${fmtValue(value, s.decimals)} ${s.unit} is ${low ? 'below the minimum' : 'above the maximum'} of ${low ? min : max} ${s.unit}.`,
        action: low ? s.lowAction : s.highAction });
    } else {
      items.push({ id: `${s.key}-${level}`, severity: 'warn',
        title: `${s.label} near ${low ? 'minimum' : 'maximum'}`,
        detail: `${fmtValue(value, s.decimals)} ${s.unit} (limit ${low ? min : max} ${s.unit}).`,
        action: low ? s.lowAction : s.highAction });
    }
  }
  return items;
}

export default function AlertsPanel({ latest, device, stale }) {
  const items = stale ? [] : buildItems(latest, device);

  return (
    <motion.section className="card alerts" initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35, duration: 0.6 }}>
      <header className="panel-head">
        <h2>Alerts &amp; actions</h2>
        <span className={`count-badge ${items.length ? 'has' : ''}`}>{items.length}</span>
      </header>

      <div className="alert-list">
        <AnimatePresence initial={false} mode="popLayout">
          {items.length === 0 ? (
            <motion.div key="clear" className="all-clear" layout
              initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}>
              <motion.span className="clear-icon" initial={{ rotate: -30, scale: 0.6 }}
                animate={{ rotate: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 220, damping: 14 }}>
                <CircleCheck size={30} />
              </motion.span>
              <p>{stale ? 'No live data yet' : 'All clear'}</p>
              <p className="muted small">{stale ? 'Alerts appear here as soon as the device reports.' : 'Every channel is comfortably inside its limits.'}</p>
            </motion.div>
          ) : items.map((it) => (
            <motion.div key={it.id} layout className={`alert-item sev-${it.severity}`}
              initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -30 }} transition={{ type: 'spring', stiffness: 260, damping: 26 }}>
              <span className="alert-icon">
                {it.severity === 'alert' ? <OctagonAlert size={18} /> : <TriangleAlert size={18} />}
              </span>
              <div>
                <p className="alert-title">{it.title}</p>
                <p className="alert-detail">{it.detail}</p>
                <p className="alert-action"><b>Action:</b> {it.action}</p>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </motion.section>
  );
}
