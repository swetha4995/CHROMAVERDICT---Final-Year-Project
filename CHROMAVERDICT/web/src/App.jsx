import { useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { SENSORS, WINDOWS } from './config';
import { useTelemetry } from './lib/useTelemetry';
import { useStatusAlerts } from './lib/useStatusAlerts';
import Header from './components/Header';
import StatusHero from './components/StatusHero';
import SensorCard from './components/SensorCard';
import AlertsPanel from './components/AlertsPanel';
import TrendsPanel from './components/TrendsPanel';
import HistoryTable from './components/HistoryTable';
import Pipeline from './components/Pipeline';
import InsightsPanel from './components/InsightsPanel';
import VerifyPanel from './components/VerifyPanel';
import SetupState from './components/SetupState';

function Background() {
  return (
    <div className="bg" aria-hidden="true">
      <span className="blob b1" />
      <span className="blob b2" />
      <span className="blob b3" />
      <span className="grid" />
    </div>
  );
}

export default function App() {
  const [windowIdx, setWindowIdx] = useState(1);
  const t = useTelemetry(WINDOWS[windowIdx]);
  const notify = useStatusAlerts(t.latest, t.stale, t.phase);

  return (
    <MotionConfig reducedMotion="user">
      <Background />
      <div className="shell">
        <Header realtime={t.realtime} notify={notify} />

        {t.phase === 'loading' && (
          <div className="loading-screen"><span className="loader big" /><p className="muted">Connecting to the cloud…</p></div>
        )}

        {(t.phase === 'setup' || t.phase === 'error') && (
          <>
            <SetupState phase={t.phase} error={t.error} onRetry={t.reload} />
            <Pipeline />
          </>
        )}

        {t.phase === 'ready' && (
          <main className="layout">
            <StatusHero latest={t.latest} device={t.device} stale={t.stale}
              sinceLast={t.sinceLast} sessionStats={t.sessionStats} />

            <div className="sensors">
              {SENSORS.map((s, i) => (
                <SensorCard key={s.key} index={i} sensor={s} latest={t.latest}
                  readings={t.readings} device={t.device} stale={t.stale} />
              ))}
            </div>

            <div className="split">
              <TrendsPanel series={t.series} seriesLoading={t.seriesLoading} device={t.device}
                windowIdx={windowIdx} setWindowIdx={setWindowIdx} />
              <AlertsPanel latest={t.latest} device={t.device} stale={t.stale} />
            </div>

            <div className="split">
              <InsightsPanel readings={t.readings} latest={t.latest} device={t.device} stale={t.stale} />
              <VerifyPanel />
            </div>

            <HistoryTable readings={t.readings} />
            <Pipeline />
          </main>
        )}

        <footer className="footer muted small">
          CHROMAVERDICT · Final Year Project · Department of CSE (IoT) ·
          ESP32 → Supabase → Vercel
        </footer>
      </div>
    </MotionConfig>
  );
}
