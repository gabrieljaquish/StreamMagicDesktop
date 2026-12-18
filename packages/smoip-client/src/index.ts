export * from './types.js';
export * from './transport.js';
export * from './client.js';
export * from './signal.js';

import type { TrackMetadata, NowPlaying } from './types.js';

/**
 * Human-readable streaming quality, e.g. "FLAC · 24-bit / 96 kHz", "MP3 · 320 kbps", "Lossless".
 * Streaming services (Spotify, TIDAL, Qobuz) only report a summary in now_playing.display.format;
 * local and radio sources may add codec, bit depth, sample rate and bitrate in play_state metadata.
 */
export function formatQuality(md: TrackMetadata = {}, display?: NowPlaying['display']): string | undefined {
  const rawCodec = (md.codec ?? md.encoding)?.toString();
  const codec = rawCodec && rawCodec.length <= 4 ? rawCodec.toUpperCase() : rawCodec;
  const bits = md.sample_format?.match(/(\d+)/)?.[1];
  const rate = md.sample_rate ? `${+(md.sample_rate / 1000).toFixed(1)} kHz` : undefined;
  const hiRes = bits && rate ? `${bits}-bit / ${rate}` : bits ? `${bits}-bit` : rate;
  const parts: string[] = [];
  if (codec) parts.push(codec);
  if (hiRes) parts.push(hiRes);
  else if (md.bitrate) parts.push(`${md.bitrate >= 1000 ? Math.round(md.bitrate / 1000) : md.bitrate} kbps`);
  const fmt = display?.format && display.format !== 'No signal' ? display.format : undefined;
  if (fmt && !parts.some((p) => p.toLowerCase().includes(fmt.toLowerCase()))) parts.push(fmt);
  else if (!fmt && md.lossless && !hiRes) parts.push('Lossless');
  const mqa = md.mqa ?? display?.mqa;
  if (mqa && mqa !== 'none') parts.push(`MQA ${mqa}`);
  return parts.length ? parts.join(' · ') : undefined;
}

/** Turn a possibly relative art URL from the device into an absolute one. */
export function resolveArtUrl(deviceHost: string, url?: string): string | undefined {
  if (!url) return undefined;
  if (/^https?:\/\//i.test(url)) return url;
  return `http://${deviceHost}${url.startsWith('/') ? '' : '/'}${url}`;
}
