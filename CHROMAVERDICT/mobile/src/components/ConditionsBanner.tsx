import React from 'react';
import { View } from 'react-native';
import { Chip, T } from './ui';
import { C } from '../theme';
import type { Reading } from '../types';

export type Verdict = { tone: 'ok' | 'info' | 'warn' | 'bad'; label: string; text: string; blocking: boolean };

/** What the latest ESP32 reading says about testing right now. */
export function verdictOf(latest: Reading | null, stale: boolean): Verdict {
  if (!latest || stale) return { tone: 'warn', label: 'NO LIVE DATA', text: 'Sensor data is not live. The environment of this test will be recorded as stale or missing.', blocking: true };
  switch (latest.overall) {
    case 'OPTIMAL': return { tone: 'ok', label: 'OPTIMAL', text: 'Conditions are within limits. Good time to test.', blocking: false };
    case 'SUITABLE (DEMO)': return { tone: 'info', label: 'SUITABLE (DEMO)', text: 'Within limits, but some values are simulated.', blocking: false };
    case 'CAUTION': return { tone: 'warn', label: 'CAUTION', text: 'A value is near its limit. The result may be less reliable.', blocking: false };
    case 'NOT SUITABLE': return { tone: 'bad', label: 'NOT SUITABLE', text: latest.alerts?.[0] ?? 'A limit is exceeded. Fix it before testing.', blocking: true };
    default: return { tone: 'warn', label: 'UNKNOWN', text: 'No status in the latest reading.', blocking: false };
  }
}

export function ConditionsBanner({ latest, stale }: { latest: Reading | null; stale: boolean }) {
  const v = verdictOf(latest, stale);
  const col = { ok: C.ok, info: C.primary, warn: C.warn, bad: C.bad }[v.tone];
  return (
    <View accessibilityLabel={`Test conditions ${v.label}`}
      style={{ borderWidth: 1, borderColor: col, borderRadius: 12, padding: 10, marginBottom: 8, backgroundColor: 'rgba(13,17,23,0.85)' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T muted style={{ fontSize: 13 }}>Test conditions</T>
        <Chip label={v.label} tone={v.tone} />
      </View>
      <T style={{ fontSize: 13, marginTop: 4 }}>{v.text}</T>
    </View>
  );
}
