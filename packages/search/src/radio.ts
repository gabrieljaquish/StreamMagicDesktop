// Internet radio: the free, open radio-browser.info directory (no key), plus radio presets
// already saved on the streamer.
import { matches } from './rank.js';
import { throwIfAborted, type Net, type SearchOptions, type SearchProvider, type SearchResult } from './types.js';

/** radio-browser asks clients to pick a server; these are its long-standing mirrors. */
export const RADIO_BROWSER_HOSTS = ['de2.api.radio-browser.info', 'fi1.api.radio-browser.info', 'de1.api.radio-browser.info', 'nl1.api.radio-browser.info'];

interface RbStation {
  stationuuid: string; name: string; url?: string; url_resolved?: string; favicon?: string;
  country?: string; countrycode?: string; state?: string; tags?: string; codec?: string; bitrate?: number; lastcheckok?: number;
}

export interface PresetLike { id: number; name: string; type?: string; class?: string; art_url?: string }

export class RadioSearchProvider implements SearchProvider {
  readonly id = 'radio';
  readonly source = 'radio' as const;
  readonly name = 'Internet radio';
  private hostIndex = 0;

  constructor(private net: Net, private getPresets: () => PresetLike[] = () => [], private hosts = RADIO_BROWSER_HOSTS) {}

  async search(query: string, opts: SearchOptions): Promise<SearchResult[]> {
    const q = query.trim();
    if (!q || (opts.kinds && !opts.kinds.includes('station'))) return [];
    const presets = this.presetMatches(q);
    let stations: SearchResult[] = [];
    try { stations = await this.directory(q, opts); } catch (e) { if (opts.signal?.aborted) throw e; if (!presets.length) throw e; }
    const seen = new Set(presets.map((p) => p.title.toLowerCase()));
    return [...presets, ...stations.filter((s) => !seen.has(s.title.toLowerCase()))];
  }

  /** Radio presets saved on the streamer (no network needed). */
  private presetMatches(q: string): SearchResult[] {
    return this.getPresets()
      .filter((p) => /radio/i.test(`${p.type ?? ''} ${p.class ?? ''}`) && matches(p.name, q))
      .map((p) => ({
        key: `radio:preset:${p.id}`, source: 'radio', origin: 'Preset on the streamer', kind: 'station',
        title: p.name, subtitle: `Preset ${p.id}`, artUrl: p.art_url, play: { type: 'preset', preset: p.id },
      }));
  }

  private async directory(q: string, opts: SearchOptions): Promise<SearchResult[]> {
    const params = new URLSearchParams({
      name: q, limit: String(opts.limit), hidebroken: 'true', order: 'clickcount', reverse: 'true',
    });
    let lastErr: unknown;
    for (let i = 0; i < this.hosts.length; i++) {
      const host = this.hosts[(this.hostIndex + i) % this.hosts.length];
      throwIfAborted(opts.signal);
      try {
        const { status, text } = await this.net.fetchText(`https://${host}/json/stations/search?${params}`, {
          headers: { 'User-Agent': 'StreamSorcerer/0.1 (+https://github.com/gabrieljaquish)' }, timeoutMs: 4000, signal: opts.signal,
        });
        if (status !== 200) throw new Error(`${host} answered ${status}`);
        this.hostIndex = (this.hostIndex + i) % this.hosts.length; // stick with a server that works
        return (JSON.parse(text) as RbStation[]).filter((s) => s.url_resolved || s.url).map((s) => this.toResult(s));
      } catch (e) {
        if (opts.signal?.aborted) throw e;
        lastErr = e;
      }
    }
    throw new Error(`radio directory unreachable (${lastErr instanceof Error ? lastErr.message : 'no answer'})`);
  }

  private toResult(s: RbStation): SearchResult {
    const where = [s.state, s.country].filter(Boolean).join(', ');
    const genre = s.tags?.split(',').slice(0, 2).join(', ');
    const url = s.url_resolved || s.url!;
    return {
      key: `radio:rb:${s.stationuuid}`,
      source: 'radio',
      origin: 'radio-browser.info',
      kind: 'station',
      title: s.name.trim(),
      subtitle: [genre, where].filter(Boolean).join(' · ') || undefined,
      artUrl: s.favicon || undefined,
      quality: [s.codec, s.bitrate ? `${s.bitrate} kbps` : ''].filter(Boolean).join(' · ') || undefined,
      play: { type: 'radio-url', name: s.name.trim(), url },
    };
  }
}
