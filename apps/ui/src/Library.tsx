// Media browser: the USB drive on the streamer and network media servers, by album, artist,
// song or folder. Built on the same index as global search (one walk of the server), and plays
// through the streamer's own UPnP player.
import React, { useEffect, useMemo, useState } from 'react';
import { matches, type BrowseEntry, type BrowseSource, type Catalog, type CatalogAlbum, type CatalogArtist, type SearchResult } from '@streamsorcerer/search';
import type { SearchApi } from './useSearch';
import { IconChevronRight, IconDisc, IconList, IconMusic, IconPlay, IconServer, IconUsb, IconUser } from './icons';

type Run = (p: Promise<unknown> | undefined) => void;
type View = 'albums' | 'artists' | 'songs' | 'folders';
const VIEWS: { id: View; label: string }[] = [
  { id: 'albums', label: 'Albums' }, { id: 'artists', label: 'Artists' }, { id: 'songs', label: 'Songs' }, { id: 'folders', label: 'Folders' },
];
const PREF_KEY = 'streamsorcerer.library';
const PAGE = 300;

function loadPref(): { source?: string; view: View } {
  try { return { view: 'albums', ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') }; } catch { return { view: 'albums' }; }
}

const fmtTime = (s?: number) => s === undefined ? '' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Art({ url, kind, size }: { url?: string; kind: 'album' | 'artist' | 'song' | 'folder' | 'playlist'; size?: number }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  const Icon = { album: IconDisc, artist: IconUser, song: IconMusic, folder: IconList, playlist: IconList }[kind];
  return url && !broken
    ? <img className="lib-art" src={url} alt="" loading="lazy" onError={() => setBroken(true)} style={size ? { width: size, height: size } : undefined} />
    : <span className="lib-art lib-art-icon" aria-hidden style={size ? { width: size, height: size } : undefined}><Icon size={size ? size / 3 : 22} /></span>;
}

/** A song list where clicking a row plays it and queues the rest of the list. */
function TrackList({ tracks, api, run, numbered, showAlbum, albumArtist }: { tracks: SearchResult[]; api: SearchApi; run: Run; numbered?: boolean; showAlbum?: boolean; albumArtist?: string }) {
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [tracks]);
  if (!tracks.length) return <p className="muted">No songs.</p>;
  return (
    <div className="lib-tracks" role="list">
      {tracks.slice(0, shown).map((t, i) => {
        const artist = t.subtitle?.split(' · ')[0];
        // On an album page, only name the artist on tracks by someone else (guests, compilations).
        const sub = showAlbum ? t.subtitle : artist && artist !== albumArtist ? artist : undefined;
        return (
        <button key={t.key} role="listitem" className="lib-track" title={`Play ${t.title}`} onClick={() => api.player && run(api.player.playList(tracks, i))}>
          <span className="lib-num muted">{numbered ? i + 1 : <Art url={t.artUrl} kind="song" size={32} />}</span>
          <span className="lib-main">
            <span className="lib-title">{t.title}</span>
            {sub && <span className="muted small lib-sub">{sub}</span>}
          </span>
          <span className="muted small lib-q">{t.quality}</span>
          <span className="muted small lib-dur">{fmtTime(t.durationS)}</span>
          <span className="lib-play" aria-hidden><IconPlay size={12} /></span>
        </button>
        );
      })}
      {tracks.length > shown && <button className="link small" onClick={() => setShown(shown + PAGE)}>Show more ({tracks.length - shown} left)</button>}
    </div>
  );
}

function AlbumGrid({ albums, onOpen }: { albums: CatalogAlbum[]; onOpen(a: CatalogAlbum): void }) {
  const [shown, setShown] = useState(PAGE);
  if (!albums.length) return <p className="muted">No albums.</p>;
  return (
    <>
      <div className="lib-grid">
        {albums.slice(0, shown).map((a) => (
          <button key={a.key} className="lib-tile" onClick={() => onOpen(a)} title={a.title}>
            <Art url={a.artUrl} kind="album" />
            <span className="lib-title">{a.title}</span>
            {a.artist && <span className="muted small lib-sub">{a.artist}</span>}
          </button>
        ))}
      </div>
      {albums.length > shown && <button className="link small" onClick={() => setShown(shown + PAGE)}>Show more</button>}
    </>
  );
}

function AlbumView({ album, src, api, run, onArtist }: { album: CatalogAlbum; src: BrowseSource; api: SearchApi; run: Run; onArtist(name: string): void }) {
  const [tracks, setTracks] = useState<SearchResult[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setTracks(null); setErr(null);
    src.provider!.albumTracks(album).then((t) => alive && setTracks(t), (e) => alive && setErr(errText(e)));
    return () => { alive = false; };
  }, [album, src]);
  const total = tracks?.reduce((s, t) => s + (t.durationS ?? 0), 0);
  return (
    <div className="lib-album">
      <div className="lib-album-head">
        <Art url={album.artUrl} kind="album" size={148} />
        <div className="lib-album-meta">
          <span className="sr-kind">Album</span>
          <h3>{album.title}</h3>
          {album.artist && <button className="link lib-artist-link" onClick={() => onArtist(album.artist!)}>{album.artist}</button>}
          <span className="muted small">{tracks ? `${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}${total ? ` · ${fmtTime(total)}` : ''}` : 'Loading…'}{album.result.quality ? ` · ${album.result.quality}` : ''}</span>
          <div><button className="btn primary" disabled={!tracks?.length || !api.player} onClick={() => tracks && api.player && run(api.player.playList(tracks, 0))}><IconPlay size={12} /> Play</button></div>
        </div>
      </div>
      {err && <p className="warn small">Couldn’t load the tracks: {err}</p>}
      {tracks && <TrackList tracks={tracks} api={api} run={run} numbered albumArtist={album.artist} />}
    </div>
  );
}

function ArtistView({ artist, catalog, api, run, onAlbum }: { artist: CatalogArtist; catalog: Catalog; api: SearchApi; run: Run; onAlbum(a: CatalogAlbum): void }) {
  const same = (s?: string) => !!s && s.localeCompare(artist.name, undefined, { sensitivity: 'base' }) === 0;
  const albums = catalog.albums.filter((a) => same(a.artist));
  const songs = catalog.songs.filter((s) => same(s.subtitle?.split(' · ')[0]));
  return (
    <div>
      <div className="row"><Art kind="artist" size={56} /><div><span className="sr-kind">Artist</span><h3>{artist.name}</h3></div>
        <span style={{ flex: 1 }} />
        <button className="btn primary" disabled={!songs.length || !api.player} onClick={() => api.player && run(api.player.playList(songs, 0))}><IconPlay size={12} /> Play all</button></div>
      {albums.length > 0 && <><h4 className="lib-h">Albums</h4><AlbumGrid albums={albums} onOpen={onAlbum} /></>}
      <h4 className="lib-h">Songs</h4>
      <TrackList tracks={songs} api={api} run={run} showAlbum />
    </div>
  );
}

function FolderView({ src, api, run }: { src: BrowseSource; api: SearchApi; run: Run }) {
  const [path, setPath] = useState<{ id: string; title: string }[]>([{ id: '0', title: src.name }]);
  const [entries, setEntries] = useState<BrowseEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setPath([{ id: '0', title: src.name }]); }, [src]);
  const here = path[path.length - 1];
  useEffect(() => {
    let alive = true;
    setEntries(null); setErr(null);
    src.provider!.browseFolder(here.id).then((e) => alive && setEntries(e), (e) => alive && setErr(errText(e)));
    return () => { alive = false; };
  }, [src, here.id]);
  const folders = entries?.filter((e) => e.container) ?? [];
  const songs = (entries ?? []).filter((e) => !e.container && e.result).map((e) => e.result!);
  return (
    <div>
      <nav className="lib-crumbs" aria-label="Folder">
        {path.map((p, i) => (
          <React.Fragment key={p.id}>
            {i > 0 && <IconChevronRight size={14} />}
            {i < path.length - 1 ? <button className="link" onClick={() => setPath(path.slice(0, i + 1))}>{p.title}</button> : <strong>{p.title}</strong>}
          </React.Fragment>
        ))}
        <span style={{ flex: 1 }} />
        {songs.length > 0 && <button className="btn secondary sm" disabled={!api.player} onClick={() => api.player && run(api.player.playList(songs, 0))}><IconPlay size={12} /> Play folder</button>}
      </nav>
      {err && <p className="warn small">Couldn’t open this folder: {err}</p>}
      {!entries && !err && <p className="muted">Loading…</p>}
      {entries && !entries.length && <p className="muted">{here.id === '0' && src.source === 'usb' ? 'No USB drive is plugged into the streamer.' : 'This folder is empty.'}</p>}
      {folders.length > 0 && (
        <div className="lib-tracks" role="list">
          {folders.map((f) => (
            <div key={f.id} role="listitem" className="lib-track lib-folder">
              <button className="lib-folder-open" onClick={() => setPath([...path, { id: f.id, title: f.title }])}>
                <span className="lib-num"><Art url={f.artUrl} kind={f.kind === 'album' ? 'album' : f.kind === 'playlist' ? 'playlist' : 'folder'} size={32} /></span>
                <span className="lib-main"><span className="lib-title">{f.title}</span>
                  {f.childCount !== undefined && <span className="muted small lib-sub">{f.childCount} {f.childCount === 1 ? 'item' : 'items'}</span>}</span>
                <IconChevronRight size={16} />
              </button>
              {f.result && <button className="btn-icon sm" title={`Play ${f.title}`} aria-label={`Play ${f.title}`} onClick={() => api.player && run(api.player.play(f.result!))}><IconPlay size={12} /></button>}
            </div>
          ))}
        </div>
      )}
      {songs.length > 0 && <TrackList tracks={songs} api={api} run={run} showAlbum />}
    </div>
  );
}

export function Library({ api, run, onOpenSettings }: { api: SearchApi; run: Run; onOpenSettings(): void }) {
  const [sources, setSources] = useState<BrowseSource[] | null>(null);
  const [pref, setPrefState] = useState(loadPref);
  const setPref = (p: Partial<typeof pref>) => { const n = { ...pref, ...p }; localStorage.setItem(PREF_KEY, JSON.stringify(n)); setPrefState(n); };
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catErr, setCatErr] = useState<string | null>(null);
  const [album, setAlbum] = useState<CatalogAlbum | null>(null);
  const [artist, setArtist] = useState<CatalogArtist | null>(null);
  const [filter, setFilter] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    api.library.browseSources().then((s) => alive && setSources(s), () => alive && setSources([]));
    return () => { alive = false; };
  }, [api.library, api.settings, api.streamerUpnp]);

  const src = sources?.find((s) => s.url === pref.source && s.provider) ?? sources?.find((s) => s.provider);
  useEffect(() => { setAlbum(null); setArtist(null); setFilter(''); }, [src?.url, pref.view]);
  useEffect(() => {
    if (!src?.provider || pref.view === 'folders') return;
    let alive = true;
    setCatalog(null); setCatErr(null);
    src.provider.catalog().then((c) => alive && setCatalog(c), (e) => alive && setCatErr(errText(e)));
    return () => { alive = false; };
  }, [src, pref.view === 'folders', reload]);

  const shown = useMemo(() => {
    if (!catalog) return null;
    const f = filter.trim();
    if (!f) return catalog;
    return {
      ...catalog,
      albums: catalog.albums.filter((a) => matches(`${a.title} ${a.artist ?? ''}`, f)),
      artists: catalog.artists.filter((a) => matches(a.name, f)),
      songs: catalog.songs.filter((s) => matches(`${s.title} ${s.subtitle ?? ''}`, f)),
    };
  }, [catalog, filter]);

  if (!sources) return <div className="library"><p className="muted">Looking for your music…</p></div>;
  if (!src) {
    return (
      <div className="library lib-empty">
        <h3>No music libraries yet</h3>
        <p className="muted">Plug a USB drive into the back of the streamer, or add a network media server (NAS or music server).</p>
        {sources.filter((s) => s.error).map((s) => <p key={s.url} className="muted small">{s.name}: {s.error}</p>)}
        <button className="btn secondary" onClick={onOpenSettings}>Add a media server</button>
      </div>
    );
  }

  const openArtistByName = (name: string) => {
    const a = catalog?.artists.find((x) => x.name.localeCompare(name, undefined, { sensitivity: 'base' }) === 0);
    if (a) { setAlbum(null); setArtist(a); }
  };
  const detail = album || artist;

  return (
    <div className="library">
      <div className="row wrap lib-bar">
        <div className="row wrap chips" role="tablist" aria-label="Library">
          {sources.filter((s) => s.provider).map((s) => (
            <button key={s.url} role="tab" aria-selected={s.url === src.url} className={`chip lib-src ${s.url === src.url ? 'on' : ''}`} onClick={() => setPref({ source: s.url })}>
              {s.source === 'usb' ? <IconUsb size={14} /> : <IconServer size={14} />} {s.name}
            </button>
          ))}
          <button className="chip" onClick={onOpenSettings} title="Add a media server in Settings">+ Add</button>
        </div>
      </div>
      <div className="row wrap lib-bar">
        <div className="row chips" role="tablist" aria-label="View">
          {VIEWS.map((v) => <button key={v.id} role="tab" aria-selected={pref.view === v.id} className={`chip ${pref.view === v.id && !detail ? 'on' : ''}`} onClick={() => { setPref({ view: v.id }); setAlbum(null); setArtist(null); }}>{v.label}</button>)}
        </div>
        <span style={{ flex: 1 }} />
        {pref.view !== 'folders' && !detail && <input className="lib-filter" type="search" placeholder={`Filter ${VIEWS.find((v) => v.id === pref.view)!.label.toLowerCase()}`} value={filter} onChange={(e) => setFilter(e.target.value)} />}
        {detail && <button className="link" onClick={() => { if (album && artist) setAlbum(null); else { setAlbum(null); setArtist(null); } }}>‹ Back</button>}
      </div>

      {pref.view === 'folders' && !detail && <FolderView src={src} api={api} run={run} />}
      {pref.view !== 'folders' && catErr && <p className="warn small">Couldn’t read {src.name}: {catErr} <button className="link small" onClick={() => setReload(reload + 1)}>Try again</button></p>}
      {pref.view !== 'folders' && !catalog && !catErr && <p className="muted">Reading {src.name}… the first look at a big library can take a minute.</p>}
      {catalog && !catalog.complete && <p className="muted small">This library is very large; only part of it is shown. Folders has everything.</p>}
      {album && <AlbumView album={album} src={src} api={api} run={run} onArtist={openArtistByName} />}
      {!album && artist && catalog && <ArtistView artist={artist} catalog={catalog} api={api} run={run} onAlbum={setAlbum} />}
      {!detail && shown && pref.view === 'albums' && <AlbumGrid albums={shown.albums} onOpen={setAlbum} />}
      {!detail && shown && pref.view === 'artists' && (
        shown.artists.length ? (
          <div className="lib-tracks" role="list">
            {shown.artists.map((a) => (
              <button key={a.key} role="listitem" className="lib-track lib-artist" onClick={() => setArtist(a)}>
                <span className="lib-num"><Art kind="artist" size={32} /></span>
                <span className="lib-main"><span className="lib-title">{a.name}</span><span className="muted small lib-sub">{a.songs} {a.songs === 1 ? 'song' : 'songs'}</span></span>
                <IconChevronRight size={16} />
              </button>
            ))}
          </div>
        ) : <p className="muted">No artists.</p>
      )}
      {!detail && shown && pref.view === 'songs' && <TrackList tracks={shown.songs} api={api} run={run} showAlbum />}
    </div>
  );
}
