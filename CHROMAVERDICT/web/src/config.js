// CHROMAVERDICT dashboard configuration.
// The publishable key is designed to be public: the database only lets it
// READ readings (Row Level Security). It can never write or delete data.
export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://zjulfmqougbngpffoldk.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_MMVFb4x746x6aBr15SbW3w_hH5jsd2S';

export const DEVICE_ID = import.meta.env.VITE_DEVICE_ID || 'chromaverdict-esp32-01';

// A device is shown as offline when no reading has arrived for this long.
export const STALE_AFTER_MS = 30_000;

// Default limits (same as the ESP32 firmware). Live limits reported by the
// device override these as soon as the first reading arrives.
export const SENSORS = [
  {
    key: 'lux', field: 'lux', source: 'lux_source', status: 'lux_status',
    label: 'Light', unit: 'lux', decimals: 0, min: 300, max: 1500, band: 100,
    color: '#ffc857', glow: 'rgba(255, 200, 87, .45)',
    lowAlert: 'Low brightness', highAlert: 'High brightness',
    lowAction: 'Switch on the enclosure LEDs or move to a brighter place.',
    highAction: 'Close the enclosure and avoid direct sunlight or strong lamps.',
    floor: 0,
  },
  {
    key: 'temp', field: 'temp_c', source: 'temp_source', status: 'temp_status',
    label: 'Temperature', unit: '°C', decimals: 1, min: 18, max: 32, band: 2,
    color: '#ff6b6b', glow: 'rgba(255, 107, 107, .45)',
    lowAlert: 'Room temperature too low', highAlert: 'Room temperature too high',
    lowAction: 'Warm the room or wait until it reaches room temperature.',
    highAction: 'Move away from heat sources, use a fan or AC and let it cool.',
    floor: -10,
  },
  {
    key: 'hum', field: 'hum_pct', source: 'hum_source', status: 'hum_status',
    label: 'Humidity', unit: '%RH', decimals: 1, min: 30, max: 70, band: 5,
    color: '#4dabf7', glow: 'rgba(77, 171, 247, .45)',
    lowAlert: 'Humidity too low', highAlert: 'Humidity too high',
    lowAction: 'Avoid AC or heater air flow; strip pads may dry too fast.',
    highAction: 'Ventilate the room, keep strips sealed, test in a drier place.',
    floor: 0, ceil: 100,
  },
];

export const OVERALL = {
  'OPTIMAL': {
    tone: 'ok', title: 'Optimal',
    text: 'All conditions are within limits. Ready to read the test strip.',
  },
  'SUITABLE (DEMO)': {
    tone: 'demo', title: 'Suitable · demo',
    text: 'All values are within limits. The light channel is running in simulation mode.',
  },
  'CAUTION': {
    tone: 'warn', title: 'Caution',
    text: 'A value is close to its limit. The strip reading may be less reliable.',
  },
  'NOT SUITABLE': {
    tone: 'alert', title: 'Not suitable',
    text: 'One or more limits are exceeded. Fix the alerts before testing.',
  },
};

export const WINDOWS = [
  { label: '15 min', minutes: 15, buckets: 90 },
  { label: '1 hour', minutes: 60, buckets: 120 },
  { label: '6 hours', minutes: 360, buckets: 144 },
  { label: '24 hours', minutes: 1440, buckets: 144 },
];
