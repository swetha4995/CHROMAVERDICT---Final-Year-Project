import { AnimatePresence, motion } from 'framer-motion';
import { Download } from 'lucide-react';
import { OVERALL, SENSORS } from '../config';
import { downloadCsv, fmtClock, fmtValue, toneOfLevel } from '../lib/format';

export default function HistoryTable({ readings }) {
  const rows = readings.slice(0, 12);

  return (
    <motion.section className="card history" initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4, duration: 0.6 }}>
      <header className="panel-head">
        <h2>Latest readings</h2>
        <button className="btn" onClick={() => downloadCsv(readings)} disabled={!readings.length}>
          <Download size={15} /> Export CSV ({readings.length})
        </button>
      </header>

      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              {SENSORS.map((s) => <th key={s.key}>{s.label}</th>)}
              <th>Overall</th>
            </tr>
          </thead>
          <tbody>
            <AnimatePresence initial={false}>
              {rows.map((r) => (
                <motion.tr key={r.id} layout
                  initial={{ opacity: 0, backgroundColor: 'rgba(91,140,255,.18)' }}
                  animate={{ opacity: 1, backgroundColor: 'rgba(91,140,255,0)' }}
                  exit={{ opacity: 0 }} transition={{ duration: 0.8 }}>
                  <td className="mono">{fmtClock(r.created_at)}</td>
                  {SENSORS.map((s) => (
                    <td key={s.key} className={`mono tone-text-${toneOfLevel(r[s.status])}`}>
                      {fmtValue(r[s.field], s.decimals)} <span className="muted small">{s.unit}</span>
                      {r[s.source] === 'SIM' && <sup className="sim-mark" title="simulation mode">sim</sup>}
                    </td>
                  ))}
                  <td><span className={`pill tone-${OVERALL[r.overall]?.tone ?? 'idle'}`}>{r.overall}</span></td>
                </motion.tr>
              ))}
            </AnimatePresence>
            {!rows.length && (
              <tr><td colSpan={SENSORS.length + 2} className="muted center">No readings yet</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </motion.section>
  );
}
