// Which sources are searched: settings, media servers (discovered or added by address)
// and the streamer's own library (USB drive).
import { loadDevice, findService, CD, type UpnpDevice } from './upnp.js';
import { UpnpSearchProvider } from './local.js';
import { RadioSearchProvider, type PresetLike } from './radio.js';
import type { Net, SearchProvider, SourceId } from './types.js';

export interface ServerSetting { url: string; name?: string; enabled: boolean; manual?: boolean }

export interface SearchSettings {
  /** "In global search" toggles. */
  sources: Record<SourceId, boolean>;
  servers: ServerSetting[];
}

export const DEFAULT_SETTINGS: SearchSettings = { sources: { local: true, usb: true, radio: true }, servers: [] };

export function normalizeSettings(s: Partial<SearchSettings> | undefined): SearchSettings {
  return {
    sources: { ...DEFAULT_SETTINGS.sources, ...(s?.sources ?? {}) },
    servers: Array.isArray(s?.servers) ? s!.servers.filter((x) => x && typeof x.url === 'string') : [],
  };
}

export interface BrowseSource { url: string; name: string; source: SourceId; provider?: UpnpSearchProvider; error?: string }

export interface ServerStatus { url: string; name: string; ok: boolean; error?: string; device?: UpnpDevice }

export interface LibraryOptions {
  net: Net;
  getSettings(): SearchSettings;
  /** The streamer's UPnP description URL (from /smoip/system/upnp), if connected. */
  getStreamerDescriptionUrl(): string | undefined;
  getPresets(): PresetLike[];
}

export class SearchLibrary {
  private devices = new Map<string, Promise<UpnpDevice>>();
  private providersByUrl = new Map<string, UpnpSearchProvider>();
  private radio: RadioSearchProvider;
  /** Last known state of each server, for Settings. */
  readonly status = new Map<string, ServerStatus>();

  constructor(private o: LibraryOptions) {
    this.radio = new RadioSearchProvider(o.net, o.getPresets);
  }

  private device(url: string): Promise<UpnpDevice> {
    let p = this.devices.get(url);
    if (!p) {
      p = loadDevice(this.o.net, url);
      this.devices.set(url, p);
      p.then((d) => this.status.set(url, { url, name: d.name, ok: true, device: d }),
        (e) => { this.devices.delete(url); this.status.set(url, { url, name: this.status.get(url)?.name ?? url, ok: false, error: String(e?.message ?? e) }); });
    }
    return p;
  }

  private async provider(url: string, source: SourceId, name?: string): Promise<UpnpSearchProvider | undefined> {
    const cached = this.providersByUrl.get(url);
    if (cached) return cached;
    const dev = await this.device(url);
    if (!findService(dev, CD)) return undefined;
    const p = new UpnpSearchProvider(this.o.net, dev, source, name);
    this.providersByUrl.set(url, p);
    return p;
  }

  /** Providers for the current settings. Servers that can't be reached are skipped. */
  async providers(): Promise<SearchProvider[]> {
    const s = this.o.getSettings();
    const jobs: Promise<SearchProvider | undefined>[] = [];
    if (s.sources.local) {
      const streamer = this.o.getStreamerDescriptionUrl();
      for (const srv of s.servers) if (srv.enabled && srv.url !== streamer) jobs.push(this.provider(srv.url, 'local').catch(() => undefined));
    }
    if (s.sources.usb) {
      const url = this.o.getStreamerDescriptionUrl();
      if (url) jobs.push(this.provider(url, 'usb', 'USB on the streamer').catch(() => undefined));
    }
    const list = (await Promise.all(jobs)).filter((p): p is SearchProvider => !!p);
    if (s.sources.radio) list.push(this.radio);
    return list;
  }

  /**
   * Libraries the media browser shows: the streamer's USB drive, then every media server added
   * in Settings, whether or not it is in global search.
   */
  async browseSources(): Promise<BrowseSource[]> {
    const s = this.o.getSettings();
    const streamer = this.o.getStreamerDescriptionUrl();
    const list: { url: string; source: SourceId; name: string }[] = [];
    if (streamer) list.push({ url: streamer, source: 'usb', name: 'USB on the streamer' });
    for (const srv of s.servers) if (srv.url !== streamer) list.push({ url: srv.url, source: 'local', name: srv.name ?? srv.url });
    return Promise.all(list.map(async (x): Promise<BrowseSource> => {
      try {
        const provider = await this.provider(x.url, x.source, x.source === 'usb' ? x.name : undefined);
        return provider ? { ...x, name: provider.name, provider } : { ...x, error: 'It isn’t a media server' };
      } catch (e) { return { ...x, error: String((e as Error)?.message ?? e) }; }
    }));
  }

  /** New URLs for tracks whose server re-numbered its files (see UpnpSearchProvider.relocate). */
  async relocate(tracks: { url: string; didl: string; title: string }[]) {
    const p = [...this.providersByUrl.values()].find((x) => tracks.some((t) => x.hasUrl(t.url)));
    return p ? p.relocate(tracks) : undefined;
  }

  /** ContentDirectory for a result's server, for playing albums and playlists. */
  async contentDirectory(udn: string) {
    for (const p of this.providersByUrl.values()) if (p.device.udn === udn) return p.contentDirectory;
    return undefined;
  }

  /** Find media servers. With `host`, ask that address directly (works across VLANs). */
  async discover(host?: string): Promise<ServerStatus[]> {
    const urls = await this.o.net.discoverMediaServers({ host, timeoutMs: 3000 });
    const streamer = this.o.getStreamerDescriptionUrl();
    const found = await Promise.all([...new Set(urls)].filter((u) => u !== streamer).map(async (url): Promise<ServerStatus | undefined> => {
      try {
        const d = await this.device(url);
        return findService(d, CD) && !/MediaRenderer/i.test(d.deviceType) ? { url, name: d.name, ok: true, device: d } : undefined;
      } catch (e) { return { url, name: url, ok: false, error: String((e as Error)?.message ?? e) }; }
    }));
    return found.filter((x): x is ServerStatus => !!x);
  }

  /** Check a description URL typed by the user. */
  async inspect(url: string): Promise<ServerStatus> {
    this.reset(url);
    try {
      const d = await this.device(url);
      if (!findService(d, CD)) return { url, name: d.name, ok: false, error: 'It isn’t a media server (no ContentDirectory)' };
      return { url, name: d.name, ok: true, device: d };
    } catch (e) { return { url, name: url, ok: false, error: String((e as Error)?.message ?? e) }; }
  }

  /** Forget cached devices, e.g. after settings change or a server moved. */
  reset(url?: string) {
    if (url) { this.devices.delete(url); this.providersByUrl.delete(url); this.status.delete(url); }
    else { this.devices.clear(); this.providersByUrl.clear(); this.status.clear(); }
  }
}
