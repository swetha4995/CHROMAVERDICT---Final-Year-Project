import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './supabase';
import { DEVICE_ID, STALE_AFTER_MS } from '../config';

const READING_COLS =
  'id,created_at,sample,uptime_s,lux,lux_source,lux_status,temp_c,temp_source,temp_status,' +
  'hum_pct,hum_source,hum_status,overall,alerts';
const DEVICE_COLS = 'device_id,name,limits,firmware,last_seen';
const KEEP = 300;            // readings kept in memory (~20 min at one per 4 s)
const POLL_MS = 15_000;      // safety-net polling when realtime is down
const SERIES_REFRESH_MS = 20_000;

const isMissingSchema = (err) =>
  !!err && (err.code === 'PGRST205' || err.code === '42P01' || err.code === 'PGRST202' ||
            /does not exist|schema cache|Could not find/i.test(err.message || ''));

/**
 * Live telemetry from Supabase:
 *  - initial load of the latest readings + device limits
 *  - Realtime INSERT subscription (instant updates)
 *  - polling fallback if the realtime socket drops
 *  - bucketed history (readings_series RPC) for the selected time window
 */
export function useTelemetry(windowCfg) {
  const [phase, setPhase] = useState('loading');          // loading | ready | setup | error
  const [error, setError] = useState(null);
  const [readings, setReadings] = useState([]);           // newest first
  const [device, setDevice] = useState(null);
  const [series, setSeries] = useState([]);
  const [seriesLoading, setSeriesLoading] = useState(true);
  const [realtime, setRealtime] = useState('connecting'); // connecting | live | down
  const [now, setNow] = useState(() => Date.now());
  const latestIdRef = useRef(0);

  const merge = useCallback((incoming) => {
    if (!incoming?.length) return;
    setReadings((prev) => {
      const seen = new Set(prev.map((r) => r.id));
      const fresh = incoming.filter((r) => !seen.has(r.id));
      if (!fresh.length) return prev;
      const next = [...fresh, ...prev]
        .sort((a, b) => b.id - a.id)
        .slice(0, KEEP);
      latestIdRef.current = next[0]?.id ?? latestIdRef.current;
      return next;
    });
  }, []);

  const loadDevice = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('devices').select(DEVICE_COLS).eq('device_id', DEVICE_ID).maybeSingle();
    if (!err) setDevice(data);
  }, []);

  const loadInitial = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('readings').select(READING_COLS)
      .eq('device_id', DEVICE_ID)
      .order('id', { ascending: false })
      .limit(KEEP);
    if (err) {
      if (isMissingSchema(err)) setPhase('setup');
      else { setError(err.message); setPhase('error'); }
      return false;
    }
    setReadings(data ?? []);
    latestIdRef.current = data?.[0]?.id ?? 0;
    await loadDevice();
    setPhase('ready');
    setError(null);
    return true;
  }, [loadDevice]);

  const pollNewer = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('readings').select(READING_COLS)
      .eq('device_id', DEVICE_ID)
      .gt('id', latestIdRef.current)
      .order('id', { ascending: false })
      .limit(KEEP);
    if (!err) merge(data);
  }, [merge]);

  // 1 s clock for "x seconds ago" labels
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Initial load, realtime subscription, polling fallback
  useEffect(() => {
    let cancelled = false;
    let channel;
    let retry;

    (async () => {
      const ok = await loadInitial();
      if (cancelled) return;
      if (!ok) {
        // Database not ready yet: try again every 20 s.
        retry = setInterval(async () => { if (await loadInitial()) clearInterval(retry); }, 20_000);
      }
      channel = supabase
        .channel(`readings-${DEVICE_ID}`)
        .on('postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'readings', filter: `device_id=eq.${DEVICE_ID}` },
          (payload) => {
            merge([payload.new]);
            setDevice((d) => (d ? { ...d, last_seen: payload.new.created_at } : d));
          })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') setRealtime('live');
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setRealtime('down');
        });
    })();

    const poll = setInterval(() => { pollNewer(); }, POLL_MS);
    const dev = setInterval(() => { loadDevice(); }, 60_000);

    return () => {
      cancelled = true;
      clearInterval(poll);
      clearInterval(dev);
      clearInterval(retry);
      if (channel) supabase.removeChannel(channel);
    };
  }, [loadInitial, loadDevice, pollNewer, merge]);

  // Bucketed history for the charts
  useEffect(() => {
    if (phase !== 'ready') return undefined;
    let cancelled = false;
    const load = async () => {
      const { data, error: err } = await supabase.rpc('readings_series', {
        p_device_id: DEVICE_ID,
        p_minutes: windowCfg.minutes,
        p_buckets: windowCfg.buckets,
      });
      if (cancelled) return;
      if (!err) setSeries((data ?? []).map((row) => ({ ...row, t: Date.parse(row.bucket) })));
      setSeriesLoading(false);
    };
    setSeriesLoading(true);
    load();
    const t = setInterval(load, SERIES_REFRESH_MS);
    return () => { cancelled = true; clearInterval(t); };
  }, [phase, windowCfg.minutes, windowCfg.buckets]);

  const latest = readings[0] ?? null;
  const lastSeenMs = latest
    ? Date.parse(latest.created_at)
    : device?.last_seen ? Date.parse(device.last_seen) : null;
  const sinceLast = lastSeenMs ? now - lastSeenMs : null;
  const stale = sinceLast === null || sinceLast > STALE_AFTER_MS;

  const sessionStats = useMemo(() => {
    if (!readings.length) return null;
    const total = readings.length;
    const notSuitable = readings.filter((r) => r.overall === 'NOT SUITABLE').length;
    return { total, notSuitable, suitablePct: Math.round(((total - notSuitable) / total) * 100) };
  }, [readings]);

  return {
    phase, error, readings, latest, device, series, seriesLoading,
    realtime, now, sinceLast, stale, sessionStats, reload: loadInitial,
  };
}
