import { motion } from 'framer-motion';
import { Cpu, Database, LayoutDashboard, Radar, Usb } from 'lucide-react';

const NODES = [
  { icon: Radar, title: 'Sensors', text: 'BH1750 light · DHT11 temperature & humidity' },
  { icon: Cpu, title: 'ESP32', text: 'Checks min/max limits, raises alerts, decides the overall status' },
  { icon: Usb, title: 'Bridge', text: 'Forwards each JSON reading securely with a device token' },
  { icon: Database, title: 'Supabase', text: 'PostgreSQL + Row Level Security + Realtime' },
  { icon: LayoutDashboard, title: 'Dashboard', text: 'Live gauges, alerts, history and export (Vercel)' },
];

export default function Pipeline() {
  return (
    <motion.section className="card pipeline" initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.6 }}>
      <header className="panel-head">
        <h2>How it works</h2>
        <span className="muted small">End-to-end data flow</span>
      </header>
      <div className="flow">
        {NODES.map((n, i) => (
          <div className="flow-step" key={n.title}>
            <motion.div className="flow-node"
              initial={{ opacity: 0, scale: 0.85 }} whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true }} transition={{ delay: i * 0.12, type: 'spring', stiffness: 200, damping: 18 }}>
              <span className="flow-icon"><n.icon size={22} /></span>
              <p className="flow-title">{n.title}</p>
              <p className="muted small">{n.text}</p>
            </motion.div>
            {i < NODES.length - 1 && (
              <div className="flow-link" aria-hidden="true">
                <span className="packet" style={{ animationDelay: `${i * 0.35}s` }} />
                <span className="packet" style={{ animationDelay: `${i * 0.35 + 1.1}s` }} />
              </div>
            )}
          </div>
        ))}
      </div>
    </motion.section>
  );
}
