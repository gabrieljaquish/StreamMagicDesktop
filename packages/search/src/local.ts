// Search a UPnP media server: a NAS or music server on the network, or the streamer's own
// ContentDirectory (which lists a USB drive plugged into it, when there is one).
import { ContentDirectory, CD, didlWrap, findService, formatResQuality, kindOf, parseDidl, parseDuration, type DidlObject, type UpnpDevice } from './upnp.js';
import { matches, normalize } from './rank.js';
import { throwIfAborted, type Net, type ResultKind, type SearchOptions, type SearchProvider, type SearchResult, type SourceId } from './types.js';

const INDEX_MAX_OBJECTS = 20000;
// How often a search may ask the server whether its library changed (GetSystemUpdateID, one
// small request). Short, because a USB drive that is pulled out and plugged back in gets new
// object ids and file paths, and results from before that no longer play.
const INDEX_RECHECK_MS = 3_000;

interface IndexEntry { kind: ResultKind; text: string; result: SearchResult }

/** One row of a folder in the media browser. */
export interface BrowseEntry {
  id: string;
  title: string;
  container: boolean;
  /** Song, album, playlist, artist; undefined for a plain folder. */
  kind?: ResultKind;
  childCount?: number;
  artUrl?: string;
  /** How to play it, for songs, albums and playlists. */
  result?: SearchResult;
}

export interface CatalogAlbum {
  key: string;
  title: string;
  artist?: string;
  artUrl?: string;
  result: SearchResult;
  /** The server's own album folder, when it has one. */
  containerId?: string;
  /** Built from tags: the tracks, in play order. */
  tracks?: SearchResult[];
  /** The library it is in, which reads its tracks. */
  provider?: { readonly name: string; albumTracks(a: CatalogAlbum, signal?: AbortSignal): Promise<SearchResult[]> };
  /** Other libraries with the same album (merged views). */
  alsoOn?: string[];
}

export interface CatalogArtist { key: string; name: string; songs: number }

/** Everything on a server, by album, artist and song: the media browser's views. */
export interface Catalog {
  albums: CatalogAlbum[];
  artists: CatalogArtist[];
  songs: SearchResult[];
  /** False when the library was too big to walk completely. */
  complete: boolean;
}

export class UpnpSearchProvider implements SearchProvider {
  readonly id: string;
  readonly name: string;
  private cd: ContentDirectory;
  private caps?: Promise<string[]>;
  private index?: { entries: IndexEntry[]; catalog: Catalog; urls: Set<string>; updateId: string; checkedAt: number; complete: boolean };
  private indexing?: Promise<void>;
  private readonly gentle: boolean;

  constructor(private net: Net, readonly device: UpnpDevice, readonly source: SourceId = 'local', name?: string) {
    const svc = findService(device, CD);
    if (!svc) throw new Error(`${device.name} has no ContentDirectory`);
    // The streamer's own media server (USB drive) is gentle-only: one request at a time, small
    // pages. In testing on a CXN100 SE, a burst of parallel Browse calls was followed by the
    // drive remounting and, once, the unit restarting.
    this.gentle = source === 'usb';
    this.cd = new ContentDirectory(net, svc, this.gentle ? { maxConcurrent: 1, pageSize: 50 } : {});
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
      const batch = queue.splice(0, this.gentle ? 1 : 4);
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
    const songs: { obj: DidlObject; result: SearchResult }[] = [];
    const folderAlbums: CatalogAlbum[] = [];
    for (const { obj, kind } of objects) {
      const result = this.toResult(obj);
      if (!result) continue;
      entries.push({ kind, result, text: [obj.title, obj.artist, kind !== 'album' ? obj.album : ''].filter(Boolean).join(' ') });
      if (kind === 'song' && obj.res?.url) songs.push({ obj, result });
      if (kind === 'album') folderAlbums.push({ key: result.key, title: obj.title, artist: obj.artist, artUrl: obj.artUrl, result, containerId: obj.id, provider: this });
    }
    const tags = this.fromTags(objects, songs);
    entries.push(...tags.albums.map((al) => ({ kind: 'album' as const, text: [al.title, al.artist].filter(Boolean).join(' '), result: al.result })));
    entries.push(...tags.newArtists.map((ar) => ({ kind: 'artist' as const, text: ar.name, result: this.artistResult(ar) })));
    const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
    const catalog: Catalog = {
      albums: [...folderAlbums, ...tags.albums].sort((x, y) => byText(x.title, y.title)),
      artists: tags.artists.sort((x, y) => byText(x.name, y.name)),
      songs: songs
        .sort((x, y) => byText(x.obj.artist ?? '', y.obj.artist ?? '') || byText(x.obj.album ?? '', y.obj.album ?? '')
          || (x.obj.trackNumber ?? 0) - (y.obj.trackNumber ?? 0) || byText(x.obj.title, y.obj.title))
        .map((x) => x.result),
      complete: !queue.length,
    };
    this.index = { entries, catalog, urls: seenUrls, updateId, checkedAt: Date.now(), complete: !queue.length };
  }

  private artistResult(a: CatalogArtist): SearchResult {
    return { key: a.key, source: this.source, origin: this.name, kind: 'artist', title: a.name, subtitle: `${a.songs} ${a.songs === 1 ? 'song' : 'songs'}`, play: { type: 'none' } };
  }

  /**
   * Albums and artists from track tags. A USB drive on the streamer is listed as plain
   * folders of files, so without this a search for an album finds only its songs. Albums and
   * artists the server already lists as folders are not repeated in search.
   */
  private fromTags(objects: { obj: DidlObject; kind: ResultKind }[], songs: { obj: DidlObject; result: SearchResult }[]) {
    const albumKey = (album: string, artist?: string) => `${normalize(album)}|${normalize(artist ?? '')}`;
    const haveAlbums = new Set(objects.filter((o) => o.kind === 'album').map((o) => albumKey(o.obj.title, o.obj.artist)));
    const folderArtists = objects.filter((o) => o.kind === 'artist');
    const haveArtists = new Set(folderArtists.map((o) => normalize(o.obj.title)));
    const groups = new Map<string, { obj: DidlObject; result: SearchResult }[]>();
    const artists = new Map<string, { name: string; songs: number }>();
    for (const o of folderArtists) artists.set(normalize(o.obj.title), { name: o.obj.title, songs: 0 });
    for (const s of songs) {
      const { obj } = s;
      if (obj.album) {
        const k = albumKey(obj.album, obj.artist);
        if (!haveAlbums.has(k)) groups.set(k, [...(groups.get(k) ?? []), s]);
      }
      if (obj.artist) {
        const k = normalize(obj.artist);
        const a = artists.get(k);
        artists.set(k, { name: a?.name ?? obj.artist, songs: (a?.songs ?? 0) + 1 });
      }
    }
    const serverId = this.device.udn;
    const albums: CatalogAlbum[] = [];
    for (const [k, list] of groups) {
      // Track order when every track has a number; otherwise the order the server lists them (file names).
      if (list.every((s) => s.obj.trackNumber)) list.sort((a, b) => a.obj.trackNumber! - b.obj.trackNumber!);
      const first = list[0].obj;
      const durations = list.map((s) => parseDuration(s.obj.res?.duration));
      const qualities = new Set(list.map((s) => formatResQuality(s.obj.res)));
      const key = `${this.source}:${serverId}:album:${k}`;
      const artUrl = list.find((s) => s.obj.artUrl)?.obj.artUrl;
      albums.push({
        key, title: first.album!, artist: first.artist, artUrl, tracks: list.map((s) => s.result), provider: this,
        result: {
          key, source: this.source, origin: this.name, kind: 'album', title: first.album!, subtitle: first.artist, artUrl,
          durationS: durations.every((d) => d !== undefined) ? durations.reduce((a, b) => a! + b!, 0) : undefined,
          quality: qualities.size === 1 ? [...qualities][0] : undefined,
          play: { type: 'upnp-tracks', serverId, tracks: list.map((s) => ({ url: s.obj.res!.url, didl: didlWrap(s.obj.xml), title: s.obj.title })) },
        },
      });
    }
    const all = [...artists].map(([k, a]) => ({ key: `${this.source}:${serverId}:artist:${k}`, name: a.name, songs: a.songs }));
    return { albums, artists: all, newArtists: all.filter((a) => !haveArtists.has(normalize(a.name))) };
  }

  /** Whether a file URL came from this server's current index. */
  hasUrl(url: string) { return !!this.index?.urls.has(url); }

  /**
   * Find tracks again after their URLs went stale. A USB drive that is replugged, or a streamer
   * that restarts, gives every file a new id and path, and the update counter can come back at
   * the same number, so the old index looks current. Re-reads the server and matches each track
   * by title, artist and album. Tracks no longer there are dropped.
   */
  async relocate(tracks: { url: string; didl: string; title: string }[]): Promise<{ url: string; didl: string; title: string }[]> {
    this.index = undefined;
    await this.ensureIndex();
    const sig = (o: { title: string; artist?: string; album?: string }) => `${normalize(o.title)}|${normalize(o.artist ?? '')}|${normalize(o.album ?? '')}`;
    const now = new Map<string, DidlObject>();
    for (const e of this.index!.entries) {
      if (e.kind !== 'song' || e.result.play.type !== 'upnp-item') continue;
      const o = parseDidl(e.result.play.didl)[0];
      if (o?.res?.url) now.set(sig(o), o);
    }
    return tracks.flatMap((t) => {
      const old = parseDidl(t.didl)[0] ?? { title: t.title };
      const hit = now.get(sig(old));
      return hit ? [{ url: hit.res!.url, didl: didlWrap(hit.xml), title: hit.title }] : [];
    });
  }

  /** The whole library by album, artist and song (walks the server once, like search). */
  async catalog(signal?: AbortSignal): Promise<Catalog> {
    await this.ensureIndex(signal);
    return this.index?.catalog ?? { albums: [], artists: [], songs: [], complete: true };
  }

  /** An album's tracks, in play order. */
  async albumTracks(album: CatalogAlbum, signal?: AbortSignal): Promise<SearchResult[]> {
    if (album.tracks) return album.tracks;
    if (!album.containerId) return [];
    const kids = (await this.cd.browseAll(album.containerId, 1000, signal)).filter((k) => !k.container && kindOf(k.cls) === 'song' && k.res?.url);
    if (kids.every((k) => k.trackNumber)) kids.sort((a, b) => a.trackNumber! - b.trackNumber!);
    return kids.map((k) => this.toResult(k)).filter((r): r is SearchResult => !!r);
  }

  /** One folder of the server, as it lists it. `0` is the top. */
  async browseFolder(id = '0', signal?: AbortSignal): Promise<BrowseEntry[]> {
    const objs = await this.cd.browseAll(id, 5000, signal);
    return objs
      .filter((o) => o.container || kindOf(o.cls))
      .map((o) => {
        const kind = kindOf(o.cls);
        const result = kind && kind !== 'artist' ? this.toResult(o) : undefined;
        return { id: o.id, title: o.title, container: o.container, kind, childCount: o.childCount, artUrl: o.artUrl, result: result?.play.type === 'none' ? undefined : result };
      });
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

/**
 * One catalog from several libraries (the media browser's "All" view). The same album or song
 * on two libraries is listed once, from the first library given; `alsoOn` names the others.
 */
export function mergeCatalogs(parts: { name: string; catalog: Catalog }[]): Catalog {
  const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
  const albums = new Map<string, CatalogAlbum>();
  const artists = new Map<string, CatalogArtist>();
  const songs = new Map<string, SearchResult>();
  for (const { name, catalog } of parts) {
    for (const a of catalog.albums) {
      const k = `${normalize(a.title)}|${normalize(a.artist ?? '')}`;
      const have = albums.get(k);
      if (!have) { albums.set(k, { ...a }); continue; }
      if (have.provider?.name === name) continue;
      // Two copies: play the one with cover art (usually the better-tagged library).
      const [keep, other] = !have.artUrl && a.artUrl ? [{ ...a }, have] : [have, a];
      keep.alsoOn = [...new Set([...(have.alsoOn ?? []), other.provider?.name ?? name])].filter((n) => n !== keep.provider?.name);
      albums.set(k, keep);
    }
    for (const a of catalog.artists) {
      const k = normalize(a.name);
      const have = artists.get(k);
      artists.set(k, have ? { ...have, songs: have.songs + a.songs } : { ...a, key: `all:artist:${k}` });
    }
    for (const s of catalog.songs) {
      const k = `${normalize(s.title)}|${normalize(s.subtitle ?? '')}`;
      if (!songs.has(k)) songs.set(k, s);
    }
  }
  return {
    albums: [...albums.values()].sort((x, y) => byText(x.title, y.title)),
    artists: [...artists.values()].sort((x, y) => byText(x.name, y.name)),
    // Stable sort: each library's own track order is kept within an album.
    songs: [...songs.values()].sort((x, y) => byText(x.subtitle ?? '', y.subtitle ?? '')),
    complete: parts.every((p) => p.catalog.complete),
  };
}
