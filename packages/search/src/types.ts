/** What a search result is. Shown to the user as a label on every suggestion. */
export type ResultKind = 'artist' | 'album' | 'song' | 'playlist' | 'station';

export const KIND_LABEL: Record<ResultKind, string> = {
  artist: 'Artist',
  album: 'Album',
  song: 'Song',
  playlist: 'Playlist',
  station: 'Radio Station',
};

/** Where a result came from. */
export type SourceId = 'local' | 'usb' | 'radio';

export const SOURCE_LABEL: Record<SourceId, string> = {
  local: 'Local media',
  usb: 'USB',
  radio: 'Radio',
};

/** How to play a result. Opaque to the UI. */
export type PlayRef =
  | { type: 'upnp-item'; serverId: string; url: string; protocolInfo?: string; didl: string }
  | { type: 'upnp-container'; serverId: string; containerId: string }
  /** An album put together from track tags, for servers with no album folders (a USB drive). */
  | { type: 'upnp-tracks'; serverId: string; tracks: { url: string; didl: string; title: string }[] }
  | { type: 'radio-url'; name: string; url: string }
  | { type: 'preset'; preset: number }
  | { type: 'none' };

export interface SearchResult {
  /** Stable across searches: source + provider id. */
  key: string;
  source: SourceId;
  /** Which server / provider instance, for display ("Living room NAS"). */
  origin?: string;
  kind: ResultKind;
  title: string;
  /** Artist, album, owner, station country... */
  subtitle?: string;
  artUrl?: string;
  durationS?: number;
  /** "FLAC · 24-bit / 96 kHz", "MP3 · 128 kbps"... */
  quality?: string;
  play: PlayRef;
  /** Relevance from 0 to 100, filled in by the ranker. */
  score?: number;
}

export interface SearchOptions {
  /** Max results per kind from each provider. */
  limit: number;
  kinds?: ResultKind[];
  signal?: AbortSignal;
}

export interface SearchProvider {
  readonly id: string;
  readonly source: SourceId;
  readonly name: string;
  search(query: string, opts: SearchOptions): Promise<SearchResult[]>;
}

/**
 * Network access. Browsers can't reach LAN devices or most APIs directly (CORS, SOAP,
 * multicast), so the desktop app supplies a native implementation and the web app a
 * relay-backed one.
 */
export interface Net {
  fetchText(url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number; signal?: AbortSignal }): Promise<{ status: number; text: string }>;
  /**
   * SSDP search for UPnP media servers. With `host`, ask that one address directly
   * (unicast, which can cross VLANs where multicast can't). Returns description URLs.
   */
  discoverMediaServers(opts?: { host?: string; timeoutMs?: number }): Promise<string[]>;
}

export class AbortedError extends Error {
  constructor() { super('aborted'); this.name = 'AbortError'; }
}

export function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new AbortedError();
}
