// Search a UPnP media server: a NAS or music server on the network, or the streamer's own
// ContentDirectory (which lists a USB drive plugged into it, when there is one).
import { ContentDirectory, CD, findService, formatResQuality, kindOf, parseDuration, type DidlObject, type UpnpDevice } from './upnp.js';
import { matches } from './rank.js';
import { throwIfAborted, type Net, type ResultKind, type SearchOptions, type SearchProvider, type SearchResult, type SourceId } from './types.js';

const INDEX_MAX_OBJECTS = 20000;
const INDEX_RECHECK_MS = 60_000;

interface IndexEntry { obj: DidlObject; kind: ResultKind; text: string }

export class UpnpSearchProvider implements SearchProvider {
  readonly id: string;
  readonly name: string;
  private cd: ContentDirectory;
  private caps?: Promise<string[]>;
  private index?: { entries: IndexEntry[]; updateId: string; checkedAt: number; complete: boolean };
  private indexing?: Promise<void>;

  constructor(private net: Net, readonly device: UpnpDevice, readonly source: SourceId = 'local', name?: string) {
    const svc = findService(device, CD);
    if (!svc) throw new Error(`${device.name} has no ContentDirectory`);
    this.cd = new ContentDirectory(net, svc);
    this.id = `${source}:${device.udn}`;
    this.name = name ?? device.name;
  }

  get contentDirectory() { return this.cd; }

  async search(query: string, opts: SearchOptions): Promise<SearchResult[]> {
    const q = query.trim();
    if (!q) return [];
    const caps = await (this.caps ??= this.cd.searchCapabilities(opts.signal).catch(() => []));
    throwIfAborted(opts.signal);
    const objs = caps.length ? await this.serverSearch(q, caps, opts) : await this.indexSearch(q, opts);
    return objs.map((o) => this.toResult(o)).filter((r): r is SearchResult => !!r);
  }

  /** The server can search: one Search per kind, in parallel. */
  private async serverSearch(q: string, caps: string[], opts: SearchOptions): Promise<DidlObject[]> {
    const all = caps.includes('*');
    const has = (f: string) => all || caps.includes(f);
    const lit = `"${q.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
    const artistField = has('upnp:artist') ? 'upnp:artist' : has('dc:creator') ? 'dc:creator' : undefined;
    const or = (...fields: (string | undefined)[]) => `(${fields.filter((f): f is string => !!f && has(f)).map((f) => `${f} contains ${lit}`).join(' or ')})`;
    const kinds = opts.kinds ?? (['artist', 'album', 'song', 'playlist'] as ResultKind[]);
    if (!has('upnp:class')) {
      // No class filter: one title search, classify what comes back.
      return (await this.cd.search('0', or('dc:title', artistField), opts.limit * 4, opts.signal)).filter((o) => kindOf(o.cls) && (!opts.kinds || opts.kinds.includes(kindOf(o.cls)!)));
    }
    const criteria: Partial<Record<ResultKind, string>> = {
      artist: `upnp:class derivedfrom "object.container.person" and ${or('dc:title')}`,
      album: `upnp:class derivedfrom "object.container.album" and ${or('dc:title', artistField)}`,
      song: `upnp:class derivedfrom "object.item.audioItem" and ${or('dc:title', artistField, 'upnp:album')}`,
      playlist: `upnp:class derivedfrom "object.container.playlistContainer" and ${or('dc:title')}`,
    };
    const runs = kinds.filter((k) => criteria[k]).map((k) =>
      this.cd.search('0', criteria[k]!, opts.limit, opts.signal).catch((e) => { if (opts.signal?.aborted) throw e; return [] as DidlObject[]; }));
    return (await Promise.all(runs)).flat();
  }

  /** The server can't search (the streamer's own library can't): walk it once, then filter locally. */
  private async indexSearch(q: string, opts: SearchOptions): Promise<DidlObject[]> {
    await this.ensureIndex(opts.signal);
    const counts: Partial<Record<ResultKind, number>> = {};
    const out: DidlObject[] = [];
    for (const e of this.index?.entries ?? []) {
      if (opts.kinds && !opts.kinds.includes(e.kind)) continue;
      if ((counts[e.kind] ?? 0) >= opts.limit) continue;
      if (!matches(e.text, q)) continue;
      counts[e.kind] = (counts[e.kind] ?? 0) + 1;
      out.push(e.obj);
    }
    return out;
  }

  private async ensureIndex(signal?: AbortSignal) {
    const now = Date.now();
    if (this.index && now - this.index.checkedAt < INDEX_RECHECK_MS) return;
    if (this.index) {
      const id = await this.cd.systemUpdateId(signal).catch(() => this.index!.updateId);
      this.index.checkedAt = now;
      if (id === this.index.updateId) return;
    }
    // Searches that arrive while indexing wait for the same walk.
    await (this.indexing ??= this.buildIndex().finally(() => { this.indexing = undefined; }));
  }

  private async buildIndex() {
    const updateId = await this.cd.systemUpdateId().catch(() => '');
    const entries: IndexEntry[] = [];
    const queue = ['0'];
    const seen = new Set<string>();
    const seenUrls = new Set<string>();
    let visited = 0;
    while (queue.length && visited < INDEX_MAX_OBJECTS) {
      const batch = queue.splice(0, 4);
      const pages = await Promise.all(batch.map((id) => this.cd.browseAll(id, 5000).catch(() => [] as DidlObject[])));
      for (const obj of pages.flat()) {
        const key = `${obj.container ? 'c' : 'i'}:${obj.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        visited++;
        const kind = kindOf(obj.cls);
        // The same track can appear under folders, albums and playlists: index it once.
        const dup = kind === 'song' && !!obj.res?.url && seenUrls.has(obj.res.url);
        if (obj.res?.url) seenUrls.add(obj.res.url);
        if (kind && !dup) entries.push({ obj, kind, text: [obj.title, obj.artist, kind !== 'album' ? obj.album : ''].filter(Boolean).join(' ') });
        // Artist containers usually just regroup the albums found elsewhere; skip them.
        if (obj.container && kind !== 'artist' && obj.childCount !== 0) queue.push(obj.id);
      }
    }
    this.index = { entries, updateId, checkedAt: Date.now(), complete: !queue.length };
  }

  toResult(o: DidlObject): SearchResult | undefined {
    const kind = kindOf(o.cls);
    if (!kind) return undefined;
    const serverId = this.device.udn;
    const subtitle = kind === 'song' ? [o.artist, o.album].filter(Boolean).join(' · ') : kind === 'album' ? o.artist : undefined;
    return {
      key: `${this.source}:${serverId}:${o.container ? 'c' : 'i'}:${o.id}`,
      source: this.source,
      origin: this.name,
      kind,
      title: o.title,
      subtitle: subtitle || undefined,
      artUrl: o.artUrl,
      durationS: parseDuration(o.res?.duration),
      quality: kind === 'song' ? formatResQuality(o.res) : undefined,
      play: o.container
        ? (kind === 'artist' ? { type: 'none' } : { type: 'upnp-container', serverId, containerId: o.id })
        : o.res?.url ? { type: 'upnp-item', serverId, url: o.res.url, protocolInfo: o.res.protocolInfo, didl: o.xml } : { type: 'none' },
    };
  }
}
