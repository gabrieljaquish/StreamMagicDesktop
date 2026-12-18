import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DeviceState } from '@streamsorcerer/smoip-client';
import {
  KIND_LABEL, SOURCE_LABEL, Player, completion, suggestions,
  type ResultKind, type SearchProgress, type SearchResult, type ServerStatus, type SourceId,
} from '@streamsorcerer/search';
import type { SearchApi } from './useSearch';
import { IconChevronRight, IconDisc, IconHistory, IconList, IconMusic, IconPlay, IconRadio, IconSearch, IconUser } from './icons';

type Run = (p: Promise<unknown> | undefined) => void;

const KIND_ICON: Record<ResultKind, (p: { size?: number }) => React.ReactElement> = { artist: IconUser, album: IconDisc, song: IconMusic, playlist: IconList, station: IconRadio };
const KIND_ORDER: ResultKind[] = ['artist', 'album', 'song', 'playlist', 'station'];
const PLURAL: Record<ResultKind, string> = { artist: 'Artists', album: 'Albums', song: 'Songs', playlist: 'Playlists', station: 'Radio Stations' };

function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

/** Run a search whenever the (debounced) query changes. */
function useResults(api: SearchApi, query: string, limit: number, debounceMs: number) {
  const q = useDebounced(query.trim(), debounceMs);
  const [progress, setProgress] = useState<SearchProgress | null>(null);
  useEffect(() => {
    if (q.length < 2) { setProgress(null); return; }
    return api.run(q, limit, setProgress);
  }, [api.run, q, limit]);
  return progress?.query === q ? progress : progress && { ...progress, done: false };
}

function Thumb({ r }: { r: SearchResult }) {
  const [broken, setBroken] = useState(false);
  return r.artUrl && !broken
    ? <img className="sr-thumb" src={r.artUrl} alt="" loading="lazy" onError={() => setBroken(true)} />
    : <span className={`sr-thumb sr-icon k-${r.kind}`} aria-hidden>{React.createElement(KIND_ICON[r.kind], { size: 18 })}</span>;
}

function ResultRow({ r, active, onAct, onHover }: { r: SearchResult; active?: boolean; onAct(): void; onHover?(): void }) {
  const playable = Player.canPlay(r);
  return (
    <div role="option" aria-selected={active} className={`sr-row ${active ? 'active' : ''}`} onMouseEnter={onHover}
      onMouseDown={(e) => e.preventDefault()} onClick={onAct} title={playable ? `Play ${r.title}` : `Show ${r.title}`}>
      <Thumb r={r} />
      <span className="sr-main">
        <span className="sr-title">{r.title}</span>
        <span className="sr-sub">
          <span className={`sr-kind k-${r.kind}`}>{KIND_LABEL[r.kind]}</span>
          {r.subtitle && <span className="muted"> · {r.subtitle}</span>}
        </span>
      </span>
      <span className="sr-meta">
        <span className={`sr-source s-${r.source}`} title={r.origin}>{SOURCE_LABEL[r.source]}</span>
        {r.quality && <span className="muted small">{r.quality}</span>}
      </span>
      <span className="sr-action" aria-hidden>{playable ? <IconPlay size={14} /> : <IconChevronRight size={16} />}</span>
    </div>
  );
}

function StatusLine({ p }: { p: SearchProgress | null }) {
  if (!p) return null;
  const parts: string[] = [];
  if (p.slow.length) parts.push(`${p.slow.join(', ')} still searching…`);
  else if (p.pending.length && !p.results.length) parts.push('Searching…');
  for (const e of p.errors) parts.push(`${e.provider} isn’t answering`);
  if (p.done && !p.results.length && !p.errors.length) parts.push('No matches in your enabled sources.');
  return parts.length ? <div className="sr-status muted small">{parts.join(' · ')}</div> : null;
}

/** The global search box in the top bar, with predictive suggestions. */
export function SearchBox({ api, run, onShowAll, nothingEnabled }: { api: SearchApi; run: Run; onShowAll(q: string): void; nothingEnabled: boolean }) {
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const progress = useResults(api, value, 5, 200);
  const items = useMemo(() => suggestions(progress?.results ?? [], 8), [progress]);
  const ghost = open && value ? completion(progress?.results ?? [], value) : undefined;
  const showRecent = open && !value.trim() && api.recent.length > 0;

  useEffect(() => setActive(-1), [items]);
  // ⌘K / Ctrl+K focuses the box from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.current?.focus(); input.current?.select(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const act = (r: SearchResult) => {
    api.remember(value);
    if (Player.canPlay(r) && api.player) { run(api.player.play(r)); setOpen(false); input.current?.blur(); }
    else { setValue(r.title); onShowAll(r.title); setOpen(false); }
  };
  const showAll = (q = value) => { if (q.trim()) { api.remember(q); onShowAll(q.trim()); setOpen(false); input.current?.blur(); } };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const atEnd = e.currentTarget.selectionStart === value.length;
    if ((e.key === 'Tab' || (e.key === 'ArrowRight' && atEnd)) && ghost && !e.shiftKey) { e.preventDefault(); setValue(ghost); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, (showRecent ? api.recent.length : items.length) - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, -1)); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (showRecent && active >= 0) { setValue(api.recent[active]); return; }
      if (active >= 0 && items[active]) act(items[active]); else showAll();
    } else if (e.key === 'Escape') { if (value) setValue(''); else input.current?.blur(); setOpen(false); }
  };

  return (
    <div className="searchbox" role="combobox" aria-expanded={open} aria-haspopup="listbox">
      <div className="sb-field">
        <span className="sb-icon" aria-hidden><IconSearch size={16} /></span>
        {ghost && <span className="sb-ghost" aria-hidden><span className="sb-typed">{value}</span>{ghost.slice(value.length)}</span>}
        <input ref={input} type="search" placeholder={nothingEnabled ? 'Search is off: turn on a source in Settings' : 'Search artists, albums, songs, radio…'}
          value={value} spellCheck={false} autoComplete="off" aria-autocomplete="both"
          onChange={(e) => { setValue(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKeyDown} />
        <kbd className="sb-kbd muted small">⌘K</kbd>
      </div>
      {open && (showRecent || value.trim().length >= 2) && (
        <div className="sb-drop" role="listbox">
          {showRecent ? (
            <>
              <div className="sb-head muted small">Recent searches</div>
              {api.recent.map((q, i) => (
                <div key={q} className={`sr-row recent ${i === active ? 'active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => setValue(q)}>
                  <span className="sr-thumb sr-icon"><IconHistory size={16} /></span><span className="sr-main"><span className="sr-title">{q}</span></span>
                </div>
              ))}
            </>
          ) : (
            <>
              {items.map((r, i) => (
                <React.Fragment key={r.key}>
                  {i === 0 && <div className="sb-head muted small">Top result</div>}
                  {i === 1 && <div className="sb-head muted small">Suggestions</div>}
                  <ResultRow r={r} active={i === active} onAct={() => act(r)} onHover={() => setActive(i)} />
                </React.Fragment>
              ))}
              <StatusLine p={progress} />
              <button className="sb-all link" onMouseDown={(e) => e.preventDefault()} onClick={() => showAll()}>See all results for “{value.trim()}” ↵</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Full results: sections per type, filters by type and source. */
export function SearchResults({ api, run, query, onQuery, onClose }: { api: SearchApi; run: Run; query: string; onQuery(q: string): void; onClose(): void }) {
  const progress = useResults(api, query, 25, 0);
  const [kind, setKind] = useState<ResultKind | 'all'>('all');
  const [source, setSource] = useState<SourceId | 'all'>('all');
  useEffect(() => { setKind('all'); setSource('all'); }, [query]);
  const results = (progress?.results ?? []).filter((r) => (kind === 'all' || r.kind === kind) && (source === 'all' || r.source === source));
  const kinds = KIND_ORDER.filter((k) => progress?.results.some((r) => r.kind === k));
  const sources = [...new Set((progress?.results ?? []).map((r) => r.source))];
  const act = (r: SearchResult) => {
    if (Player.canPlay(r) && api.player) run(api.player.play(r));
    else onQuery(r.title);
  };
  return (
    <div className="search-results">
      <div className="row">
        <h3>Results for “{query}”</h3>
        <button className="link" onClick={onClose}>Close</button>
      </div>
      <div className="row wrap chips">
        <button className={`chip ${kind === 'all' ? 'on' : ''}`} onClick={() => setKind('all')}>All</button>
        {kinds.map((k) => <button key={k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{PLURAL[k]}</button>)}
        {sources.length > 1 && <span className="chip-sep" />}
        {sources.length > 1 && sources.map((s) => (
          <button key={s} className={`chip ${source === s ? 'on' : ''}`} onClick={() => setSource(source === s ? 'all' : s)}>{SOURCE_LABEL[s]}</button>
        ))}
      </div>
      <StatusLine p={progress} />
      {kind === 'all' && results.length > 0 && (
        <section className="sr-section">
          <h4>Top result</h4>
          <ResultRow r={results[0]} onAct={() => act(results[0])} />
        </section>
      )}
      {KIND_ORDER.filter((k) => kind === 'all' || kind === k).map((k) => {
        const list = results.filter((r) => r.kind === k);
        if (!list.length) return null;
        const shown = kind === 'all' ? list.slice(0, 6) : list;
        return (
          <section key={k} className="sr-section">
            <div className="row"><h4>{PLURAL[k]}</h4>
              {kind === 'all' && list.length > shown.length && <button className="link small" onClick={() => setKind(k)}>All {list.length}</button>}</div>
            {shown.map((r) => <ResultRow key={r.key} r={r} onAct={() => act(r)} />)}
          </section>
        );
      })}
    </div>
  );
}

const STREAMING: { id: string; name: string; source: string }[] = [
  { id: 'spotify', name: 'Spotify', source: 'SPOTIFY' },
  { id: 'tidal', name: 'TIDAL', source: 'TIDAL' },
  { id: 'qobuz', name: 'Qobuz', source: 'QOBUZ' },
];

/** Settings > Search sources: "On the streamer" and "In global search" for every source. */
export function SearchSourcesPane({ api, state }: { api: SearchApi; state: DeviceState }) {
  const { settings, setSettings } = api;
  const [scanning, setScanning] = useState(false);
  const [found, setFound] = useState<ServerStatus[] | null>(null);
  const [addr, setAddr] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const setSource = (id: SourceId, on: boolean) => setSettings({ ...settings, sources: { ...settings.sources, [id]: on } });
  const addServers = (list: ServerStatus[], manual: boolean) => {
    const known = new Set(settings.servers.map((s) => s.url));
    const added = list.filter((s) => s.ok && !known.has(s.url)).map((s) => ({ url: s.url, name: s.name, enabled: true, manual }));
    if (added.length) setSettings({ ...settings, servers: [...settings.servers, ...added] });
    return added.length;
  };
  const scan = async (host?: string) => {
    setScanning(true); setMsg(null);
    try {
      const list = host && /^https?:\/\//i.test(host)
        ? [await api.library.inspect(host)] // a full description URL
        : await api.library.discover(host || undefined);
      setFound(list);
      const n = addServers(list, !!host);
      setMsg(list.length === 0
        ? host ? `No media server answered at ${host}.` : 'No media servers answered. Servers on another VLAN need their address added below.'
        : n ? `Added ${n} server${n > 1 ? 's' : ''}.` : 'No new servers found.');
      if (host) setAddr('');
    } catch (e) {
      setMsg(`Couldn't reach it: ${e instanceof Error ? e.message : String(e)}`);
    } finally { setScanning(false); }
  };

  const streamerState = (id: string) => {
    const src = state.sources.find((s) => s.id === id);
    return !src ? 'Not available' : src.ui_selectable === false ? 'Hidden' : 'Enabled';
  };

  return (
    <section className="search-sources">
      <p className="muted small ss-intro">Choose what the search box at the top looks through.</p>
      <div className="ss-grid">
        <span className="muted small">Source</span><span className="muted small">On the streamer</span><span className="muted small">In global search</span>

        <span>Network media servers<span className="muted small block">NAS and music servers (UPnP / DLNA)</span></span>
        <span className="muted small">Built in</span>
        <input type="checkbox" checked={settings.sources.local} onChange={(e) => setSource('local', e.target.checked)} />

        <span>USB drive on the streamer<span className="muted small block">{api.streamerUpnp ? 'Found through the streamer’s media player' : 'Streamer’s media player not found'}</span></span>
        <span className="muted small">Built in</span>
        <input type="checkbox" checked={settings.sources.usb} onChange={(e) => setSource('usb', e.target.checked)} />

        <span>Internet radio<span className="muted small block">radio-browser.info directory and your radio presets</span></span>
        <span className="muted small">Built in</span>
        <input type="checkbox" checked={settings.sources.radio} onChange={(e) => setSource('radio', e.target.checked)} />

        {STREAMING.map((s) => (
          <React.Fragment key={s.id}>
            <span className="muted">{s.name}</span>
            <span className="muted small">{streamerState(s.source)}</span>
            <input type="checkbox" disabled checked={false} title="Searching streaming services isn’t supported yet" />
          </React.Fragment>
        ))}
      </div>
      <p className="muted small">Streaming services can't be searched yet. They keep working on the streamer and in their own apps.</p>

      {settings.sources.local && (
        <div className="ss-servers">
          <div className="row"><strong className="small">Media servers</strong>
            <button className="link small" disabled={scanning} onClick={() => scan()}>{scanning ? 'Searching…' : 'Find on network'}</button></div>
          {settings.servers.length === 0 && <p className="muted small">None added yet.</p>}
          {settings.servers.map((s) => {
            const st = api.library.status.get(s.url);
            return (
              <div key={s.url} className="ss-server">
                <input type="checkbox" checked={s.enabled} title="Include in global search"
                  onChange={(e) => setSettings({ ...settings, servers: settings.servers.map((x) => x.url === s.url ? { ...x, enabled: e.target.checked } : x) })} />
                <span>{st?.name ?? s.name ?? s.url}<span className="muted small block">{new URL(s.url).host}{st && !st.ok ? ` · unreachable: ${st.error}` : ''}</span></span>
                <button className="link small" onClick={() => { api.library.reset(s.url); setSettings({ ...settings, servers: settings.servers.filter((x) => x.url !== s.url) }); }}>Remove</button>
              </div>
            );
          })}
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (addr.trim()) scan(addr.trim()); }}>
            <input placeholder="Server address, e.g. 10.0.20.5" value={addr} onChange={(e) => setAddr(e.target.value)} />
            <button type="submit" disabled={scanning || !addr.trim()}>Add</button>
          </form>
          {msg && <p className="muted small">{msg}</p>}
          {found?.filter((f) => !f.ok).map((f) => <p key={f.url} className="muted small">{f.name}: {f.error}</p>)}
        </div>
      )}
    </section>
  );
}
