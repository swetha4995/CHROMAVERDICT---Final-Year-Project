import { motion } from 'framer-motion';
import { Bell, BellOff, Radio, Wifi, WifiOff } from 'lucide-react';

function Logo() {
  return (
    <svg viewBox="0 0 64 64" className="logo" aria-hidden="true">
      <defs>
        <linearGradient id="logoG" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff5f6d" />
          <stop offset=".35" stopColor="#ffc371" />
          <stop offset=".65" stopColor="#47e3a4" />
          <stop offset="1" stopColor="#5b8cff" />
        </linearGradient>
      </defs>
      <path d="M32 7c8.5 11.5 16 20 16 29.5a16 16 0 0 1-32 0C16 27 23.5 18.5 32 7z" fill="url(#logoG)" />
      <path d="M24.5 38a7.5 7.5 0 0 0 7.5 7.5" stroke="#fff" strokeOpacity=".75" strokeWidth="3.2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export default function Header({ realtime, notify }) {
  const label = realtime === 'live' ? 'Realtime' : realtime === 'down' ? 'Polling' : 'Connecting';
  const Icon = realtime === 'live' ? Wifi : realtime === 'down' ? WifiOff : Radio;
  return (
    <motion.header className="topbar" initial={{ opacity: 0, y: -16 }}
      animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
      <div className="brand">
        <motion.span className="logo-wrap" animate={{ rotate: [0, -6, 6, 0] }}
          transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}>
          <Logo />
        </motion.span>
        <div>
          <p className="brand-name">CHROMAVERDICT</p>
          <p className="brand-sub">IoT test-environment monitor for reliable strip analysis</p>
        </div>
      </div>
      <div className="top-actions">
        {notify?.notifySupported && (
          <button type="button" className={`icon-btn ${notify.notifyEnabled ? 'on' : ''}`} onClick={notify.toggleNotify}
            title={notify.notifyEnabled ? 'Alert notifications on (click to turn off)' : 'Get a notification when conditions become unsuitable'}
            aria-pressed={notify.notifyEnabled}>
            {notify.notifyEnabled ? <Bell size={16} /> : <BellOff size={16} />}
            <span className="icon-btn-label">{notify.notifyEnabled ? 'Alerts on' : 'Alerts off'}</span>
          </button>
        )}
        <div className={`conn conn-${realtime}`} title="Connection to the cloud database">
          <span className="pulse" />
          <Icon size={15} />
          <span>{label}</span>
        </div>
      </div>
    </motion.header>
  );
}
