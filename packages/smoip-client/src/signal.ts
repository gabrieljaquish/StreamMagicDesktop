/**
 * Wi-Fi signal helpers.
 *
 * The streamer reports no dBm. /system/network/wireless → `current.signal` is a 0-100
 * link-quality score (verified on a CXN100 SE, fw v142: 88-91, varies every second), and
 * /system/network/state has a coarse `signal_bars` (0-3). We show the score, an *estimated*
 * dBm using the common Linux mapping, and a 5-level rating.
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
  /** The streamer's 0-100 quality score, when known. */
  score?: number;
  /** Estimated dBm from the score; always present it as an estimate. */
  estDbm?: number;
}

/** Common Linux conversion of a 0-100 quality score: 100 → -40 dBm, 50 → -70, 0 → -100. */
export function scoreToDbm(score: number): number {
  return Math.round(-40 - (100 - Math.max(0, Math.min(100, score))) * 0.6);
}

const LEVELS: Record<SignalQuality['level'], { label: string; color: string }> = {
  5: { label: 'Great', color: '#2fb35a' },
  4: { label: 'Good', color: '#8bc34a' },
  3: { label: 'Fair', color: '#f2c12e' },
  2: { label: 'Weak', color: '#f08a24' },
  1: { label: 'Poor – check network connection', color: '#e0453a' },
};

/** Score thresholds ≈ -50 / -60 / -67 / -75 dBm (−67 dBm is the usual floor for reliable streaming). */
export function levelFromScore(score: number): SignalQuality['level'] {
  if (score >= 83) return 5;
  if (score >= 67) return 4;
  if (score >= 55) return 3;
  if (score >= 42) return 2;
  return 1;
}

/** Rate the Wi-Fi link from the 0-100 score when available, otherwise from the 0-3 bars. */
export function signalQuality(opts: { score?: number; bars?: number }): SignalQuality | undefined {
  const { score, bars } = opts;
  if (typeof score === 'number' && Number.isFinite(score)) {
    const level = levelFromScore(score);
    return { level, ...LEVELS[level], score: Math.round(score), estDbm: scoreToDbm(score) };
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
