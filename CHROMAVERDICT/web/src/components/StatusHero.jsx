import { AnimatePresence, motion } from 'framer-motion';
import { Activity, Clock, Cpu, Hash, ShieldCheck, TriangleAlert } from 'lucide-react';
import { OVERALL, SENSORS } from '../config';
import { fmtAgo } from '../lib/format';

function fmtUptime(s) {
  if (!Number.isFinite(s)) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

export default function StatusHero({ latest, device, stale, sinceLast, sessionStats }) {
  const info = latest ? OVERALL[latest.overall] : null;
  const tone = stale ? 'idle' : info?.tone ?? 'idle';
  const title = stale ? (latest ? 'Device offline' : 'Waiting for device') : info?.title;
  const text = stale
    ? (latest ? `No reading for ${fmtAgo(sinceLast).replace(' ago', '')}. Check the ESP32 and the bridge.`
              : 'The dashboard is connected to the database and will update as soon as the first reading arrives.')
    : info?.text;

  const statuses = latest ? SENSORS.map((s) => latest[s.status] || '') : [];
  const alerts = statuses.filter((s) => s.startsWith('ALERT') || s === 'NO DATA').length;
  const warnings = statuses.filter((s) => s.startsWith('WARN')).length;

  return (
    <motion.section
      className={`card hero tone-${tone}`}
      initial={{ opacity: 0, y: 20, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="orb" aria-hidden="true">
        <span className="orb-ring r1" />
        <span className="orb-ring r2" />
        <span className="orb-ring r3" />
        <span className="orb-core">
          {tone === 'ok' || tone === 'demo' ? <ShieldCheck size={34} /> : tone === 'idle' ? <Activity size={34} /> : <TriangleAlert size={34} />}
        </span>
      </div>

      <div className="hero-main">
        <p className="eyebrow">Overall test-environment status</p>
        <AnimatePresence mode="wait">
          <motion.h1
            key={title}
            className="hero-title"
            initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -14, filter: 'blur(6px)' }}
            transition={{ duration: 0.45 }}
          >
            {title}
          </motion.h1>
        </AnimatePresence>
        <p className="hero-text">{text}</p>

        <div className="hero-stats">
          <div className="stat"><TriangleAlert size={15} /><span><b>{alerts}</b> alert{alerts === 1 ? '' : 's'}</span></div>
          <div className="stat"><Activity size={15} /><span><b>{warnings}</b> warning{warnings === 1 ? '' : 's'}</span></div>
          <div className="stat"><Clock size={15} /><span>updated <b>{fmtAgo(sinceLast)}</b></span></div>
          <div className="stat"><Hash size={15} /><span>reading <b>#{latest?.sample ?? '—'}</b></span></div>
          <div className="stat"><Cpu size={15} /><span>uptime <b>{fmtUptime(latest?.uptime_s)}</b></span></div>
          {sessionStats && (
            <div className="stat"><ShieldCheck size={15} />
              <span><b>{sessionStats.suitablePct}%</b> suitable (last {sessionStats.total})</span>
            </div>
          )}
        </div>
      </div>

      <div className="hero-device">
        <p className="eyebrow">Device</p>
        <p className="device-name">{device?.name ?? 'CHROMAVERDICT Lab Unit'}</p>
        <p className="muted small mono">{device?.device_id ?? 'chromaverdict-esp32-01'}</p>
        <p className={`device-state ${stale ? 'off' : 'on'}`}>
          <span className="dot" /> {stale ? 'offline' : 'online'}
        </p>
      </div>
    </motion.section>
  );
}
