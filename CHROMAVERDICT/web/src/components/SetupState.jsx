import { motion } from 'framer-motion';
import { Database, RefreshCw, Terminal } from 'lucide-react';

const STEPS = {
  setup: {
    icon: Database,
    title: 'Database not initialised yet',
    text: 'The dashboard reached Supabase, but the CHROMAVERDICT tables do not exist yet.',
    steps: [
      'Open the Supabase dashboard → SQL Editor → New query.',
      'Paste the contents of CHROMAVERDICT/database/schema.sql and press Run.',
      'Start the bridge on the laptop: python CHROMAVERDICT/bridge/bridge.py',
    ],
  },
  error: {
    icon: Terminal,
    title: 'Could not reach the database',
    text: 'Check the internet connection and the Supabase project status.',
    steps: [],
  },
};

export default function SetupState({ phase, error, onRetry }) {
  const cfg = STEPS[phase] ?? STEPS.error;
  return (
    <motion.section className="card setup" initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5 }}>
      <div className="radar" aria-hidden="true">
        <span className="sweep" /><span className="ring a" /><span className="ring b" /><span className="ring c" />
        <cfg.icon size={30} className="radar-icon" />
      </div>
      <div>
        <h2>{cfg.title}</h2>
        <p className="muted">{cfg.text}</p>
        {error && <p className="error-text mono small">{error}</p>}
        {cfg.steps.length > 0 && (
          <ol className="steps">
            {cfg.steps.map((s, i) => (
              <motion.li key={s} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.2 + i * 0.12 }}>{s}</motion.li>
            ))}
          </ol>
        )}
        <button className="btn primary" onClick={onRetry}><RefreshCw size={15} /> Check again</button>
        <p className="muted small">This page also re-checks automatically every 20 seconds.</p>
      </div>
    </motion.section>
  );
}
