/**
 * Wi-Fi signal helpers.
 *
 * The streamer reports no dBm. /system/network/wireless → `current.signal` is a 0-100
 * link-quality score (verified on a CXN100 SE, fw v142: 88-91, varies every second), and
 * /system/network/state has a coarse `signal_bars` (0-3). We show the score as a percentage
 * and a 5-level rating; we don't invent a dBm the device doesn't report.
 */

export interface WirelessLink {
  signal?: number;
  frequency?: number;
  encryption?: string;
  bssid?: string;
  name?: string;
  ssid?: string;
  [k: string]: unknown;
}

export interface SignalQuality {
  /** 1 (poor) to 5 (great). */
  level: 1 | 2 | 3 | 4 | 5;
  label: string;
  /** CSS colour for the lit bars. */
  color: string;
  /** The streamer's 0-100 signal score (shown as %), when known. */
  score?: number;
}

const LEVELS: Record<SignalQuality['level'], { label: string; color: string }> = {
  5: { label: 'Great', color: '#2fb35a' },
  4: { label: 'Good', color: '#8bc34a' },
  3: { label: 'Fair', color: '#f2c12e' },
  2: { label: 'Weak', color: '#f08a24' },
  1: { label: 'Poor – check network connection', color: '#e0453a' },
};

/** Rating bands on the 0-100 score: 80+ / 65+ / 50+ / 35+ / below. */
export function levelFromScore(score: number): SignalQuality['level'] {
  if (score >= 80) return 5;
  if (score >= 65) return 4;
  if (score >= 50) return 3;
  if (score >= 35) return 2;
  return 1;
}

/** Rate the Wi-Fi link from the 0-100 score when available, otherwise from the 0-3 bars. */
export function signalQuality(opts: { score?: number; bars?: number }): SignalQuality | undefined {
  const { score, bars } = opts;
  if (typeof score === 'number' && Number.isFinite(score)) {
    const level = levelFromScore(score);
    return { level, ...LEVELS[level], score: Math.round(score) };
  }
  if (typeof bars === 'number') {
    const level = ([1, 2, 3, 4] as const)[Math.max(0, Math.min(3, Math.round(bars)))];
    return { level, ...LEVELS[level] };
  }
  return undefined;
}

/** "2.4 GHz · ch 6" from a frequency in MHz. */
export function describeBand(mhz?: number): string | undefined {
  if (!mhz) return undefined;
  let ch: number | undefined;
  if (mhz >= 2412 && mhz <= 2472) ch = (mhz - 2407) / 5;
  else if (mhz === 2484) ch = 14;
  else if (mhz >= 5000 && mhz < 5925) ch = (mhz - 5000) / 5;
  else if (mhz >= 5925 && mhz <= 7125) ch = (mhz - 5950) / 5;
  const band = mhz < 3000 ? '2.4 GHz' : mhz < 5925 ? '5 GHz' : '6 GHz';
  return ch ? `${band} · ch ${ch}` : band;
}
