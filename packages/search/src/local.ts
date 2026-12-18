// Search a UPnP media server: a NAS or music server on the network, or the streamer's own
// ContentDirectory (which lists a USB drive plugged into it, when there is one).
import { ContentDirectory, CD, didlWrap, findService, formatResQuality, kindOf, parseDuration, type DidlObject, type UpnpDevice } from './upnp.js';
import { matches, normalize } from './rank.js';
import { throwIfAborted, type Net, type ResultKind, type SearchOptions, type SearchProvider, type SearchResult, type SourceId } from './types.js';

const INDEX_MAX_OBJECTS = 20000;
// How often a search may ask the server whether its library changed (GetSystemUpdateID, one
// small request). Short, because a USB drive that is pulled out and plugged back in gets new
// object ids and file paths, and results from before that no longer play.
const INDEX_RECHECK_MS = 3_000;

interface IndexEntry { kind: ResultKind; text: string; result: SearchResult }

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
    if (!caps.length) return this.indexSearch(q, opts);
    const objs = await this.serverSearch(q, caps, opts);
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
  private async indexSearch(q: string, opts: SearchOptions): Promise<SearchResult[]> {
    await this.ensureIndex(opts.signal);
    throwIfAborted(opts.signal);
    const counts: Partial<Record<ResultKind, number>> = {};
    const out: SearchResult[] = [];
    for (const e of this.index?.entries ?? []) {
      if (opts.kinds && !opts.kinds.includes(e.kind)) continue;
      if ((counts[e.kind] ?? 0) >= opts.limit) continue;
      if (!matches(e.text, q)) continue;
      counts[e.kind] = (counts[e.kind] ?? 0) + 1;
      out.push(e.result);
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
    const objects: { obj: DidlObject; kind: ResultKind }[] = [];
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
        if (kind && !dup) objects.push({ obj, kind });
        // Artist containers usually just regroup the albums found elsewhere; skip them.
        if (obj.container && kind !== 'artist' && obj.childCount !== 0) queue.push(obj.id);
      }
    }
    const entries: IndexEntry[] = [];
    for (const { obj, kind } of objects) {
      const result = this.toResult(obj);
      if (result) entries.push({ kind, result, text: [obj.title, obj.artist, kind !== 'album' ? obj.album : ''].filter(Boolean).join(' ') });
    }
    entries.push(...this.tagEntries(objects));
    this.index = { entries, updateId, checkedAt: Date.now(), complete: !queue.length };
  }

  /**
   * Albums and artists that exist only as track tags. A USB drive on the streamer is listed
   * as plain folders of files, so without this a search for an album finds only its songs.
   * Albums and artists the server already lists as folders are not repeated.
   */
  private tagEntries(objects: { obj: DidlObject; kind: ResultKind }[]): IndexEntry[] {
    const albumKey = (album: string, artist?: string) => `${normalize(album)}|${normalize(artist ?? '')}`;
    const haveAlbums = new Set(objects.filter((o) => o.kind === 'album').map((o) => albumKey(o.obj.title, o.obj.artist)));
    const haveArtists = new Set(objects.filter((o) => o.kind === 'artist').map((o) => normalize(o.obj.title)));
    const albums = new Map<string, DidlObject[]>();
    const artists = new Map<string, { name: string; songs: number }>();
    for (const { obj, kind } of objects) {
      if (kind !== 'song' || !obj.res?.url) continue;
      if (obj.album) {
        const k = albumKey(obj.album, obj.artist);
        if (!haveAlbums.has(k)) albums.set(k, [...(albums.get(k) ?? []), obj]);
      }
      if (obj.artist) {
        const k = normalize(obj.artist);
        if (!haveArtists.has(k)) artists.set(k, { name: artists.get(k)?.name ?? obj.artist, songs: (artists.get(k)?.songs ?? 0) + 1 });
      }
    }
    const serverId = this.device.udn;
    const out: IndexEntry[] = [];
    for (const [k, songs] of albums) {
      // Track order when every track has a number; otherwise the order the server lists them (file names).
      if (songs.every((s) => s.trackNumber)) songs.sort((a, b) => a.trackNumber! - b.trackNumber!);
      const first = songs[0];
      const durations = songs.map((s) => parseDuration(s.res?.duration));
      const qualities = new Set(songs.map((s) => formatResQuality(s.res)));
      out.push({
        kind: 'album',
        text: [first.album, first.artist].filter(Boolean).join(' '),
        result: {
          key: `${this.source}:${serverId}:album:${k}`,
          source: this.source,
          origin: this.name,
          kind: 'album',
          title: first.album!,
          subtitle: first.artist,
          artUrl: songs.find((s) => s.artUrl)?.artUrl,
          durationS: durations.every((d) => d !== undefined) ? durations.reduce((a, b) => a! + b!, 0) : undefined,
          quality: qualities.size === 1 ? [...qualities][0] : undefined,
          play: { type: 'upnp-tracks', serverId, tracks: songs.map((s) => ({ url: s.res!.url, didl: didlWrap(s.xml), title: s.title })) },
        },
      });
    }
    for (const [k, a] of artists) {
      out.push({
        kind: 'artist',
        text: a.name,
        result: { key: `${this.source}:${serverId}:artist:${k}`, source: this.source, origin: this.name, kind: 'artist', title: a.name, subtitle: `${a.songs} ${a.songs === 1 ? 'song' : 'songs'}`, play: { type: 'none' } },
      });
    }
    return out;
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
