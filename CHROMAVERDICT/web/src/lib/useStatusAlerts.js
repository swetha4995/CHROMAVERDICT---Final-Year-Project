import { useCallback, useEffect, useRef, useState } from 'react';
import { OVERALL } from '../config';

const KEY = 'chromaverdict.notify';
const BASE_TITLE = 'CHROMAVERDICT · Live Monitor';
const ICON = { 'OPTIMAL': '🟢', 'SUITABLE (DEMO)': '🔵', 'CAUTION': '🟠', 'NOT SUITABLE': '🔴' };
const supported = typeof window !== 'undefined' && 'Notification' in window;

/**
 * Keeps the browser tab title in step with the live status and, when the user
 * switches it on, shows a desktop notification whenever conditions become
 * NOT SUITABLE, recover, or the device goes offline.
 */
export function useStatusAlerts(latest, stale, phase) {
  const [enabled, setEnabled] = useState(() => supported && localStorage.getItem(KEY) === '1'
    && Notification.permission === 'granted');
  const prev = useRef(null);

  const status = phase !== 'ready' ? null : stale ? 'OFFLINE' : latest?.overall ?? null;

  useEffect(() => {
    if (!status) { document.title = BASE_TITLE; return; }
    const label = status === 'OFFLINE' ? 'Offline' : OVERALL[status]?.title ?? status;
    document.title = `${status === 'OFFLINE' ? '⚪' : ICON[status] ?? ''} ${label} · CHROMAVERDICT`;
  }, [status]);

  useEffect(() => {
    const before = prev.current;
    prev.current = status;
    if (!enabled || !before || !status || before === status) return;
    let body = null;
    if (status === 'NOT SUITABLE') body = 'Conditions are NOT SUITABLE for strip testing. Check the alerts.';
    else if (status === 'OFFLINE') body = 'The device stopped reporting. Check the ESP32 and the bridge.';
    else if (before === 'NOT SUITABLE' || before === 'OFFLINE') body = `Back to ${OVERALL[status]?.title ?? status}.`;
    if (!body) return;
    try {
      const n = new Notification('CHROMAVERDICT', { body, icon: '/favicon.svg', tag: 'chromaverdict-status' });
      n.onclick = () => { window.focus(); n.close(); };
    } catch { /* some mobile browsers only allow notifications from a service worker */ }
  }, [status, enabled]);

  const toggle = useCallback(async () => {
    if (!supported) return;
    if (enabled) { setEnabled(false); localStorage.setItem(KEY, '0'); return; }
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    const on = perm === 'granted';
    setEnabled(on); localStorage.setItem(KEY, on ? '1' : '0');
  }, [enabled]);

  return { notifySupported: supported, notifyEnabled: enabled, toggleNotify: toggle };
}
