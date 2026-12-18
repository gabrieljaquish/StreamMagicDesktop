import React, { useEffect, useLayoutEffect, useState } from 'react';
import { resolveArtUrl, formatQuality, signalQuality, describeBand, EQ_PRESETS, type WirelessLink, type SignalQuality, type Source, type StreamMagicClient, type DeviceState, type DisplayBrightness } from '@streamsorcerer/smoip-client';
import { useDevice, useRunner, useTick } from './useDevice';
import { isTauri, discoverStreamers, pinnedDevice, type FoundStreamer } from './transport';
import { useTray, TRAY_TITLE_KEY } from './tray';
import { useSystemMedia } from './media';
import { useAboutPanel, AboutPanel } from './About';
import { useSearch, type SearchApi } from './useSearch';
import { MediaServersPane, NOT_SEARCHABLE, SEARCH_FOR_SOURCE, SearchBox, SearchResults } from './Search';
import { IconChevronDown, IconGrip, IconNext, IconPause, IconPlay, IconPower, IconPrev, IconRepeat, IconShuffle, IconWifiOff, sourceIcon } from './icons';
import { Group, Segmented, SettingRow, Switch } from './controls';
import { VolumeRing } from './VolumeRing';
import { SourceRail } from './SourceRail';
import { moveSource, recordUse, resetOrder, setAuto, useSourceOrder } from './sourceOrder';
import { useArtColor } from './useArtColor';
import { ACCENTS, useAppearance, type Mode } from './theme';

const HOST_KEY = 'streamsorcerer.host';

export function App() {
  const [host, setHost] = useState<string | null>(() => localStorage.getItem(HOST_KEY));
  const { client, state, status, error } = useDevice(host);
  const { run, toast } = useRunner();
  useTray(client, state, status === 'connected');
  useSystemMedia(client, state, host);
  const about = useAboutPanel();
  const search = useSearch(client, state);
  const [resultsFor, setResultsFor] = useState<string | null>(null);
  const searchOff = !Object.values(search.settings.sources).some(Boolean);
  // Keyboard: space play/pause, up/down volume, M mute (ignored while typing in a field).
  useEffect(() => {
    if (!client) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
      const z = client.state.zone;
      if (e.key === ' ') { e.preventDefault(); run(client.togglePlay()); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const d = e.key === 'ArrowUp' ? 1 : -1;
        run(z?.pre_amp_mode ? client.setVolume((z.volume_percent ?? 0) + 2 * d) : client.volumeStep(d));
      } else if (e.key === 'm' || e.key === 'M') run(client.setMute(!z?.mute));
      else if (e.key === 'ArrowRight' && e.shiftKey) run(client.next());
      else if (e.key === 'ArrowLeft' && e.shiftKey) run(client.previous());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [client]);
  const [tab, setTab] = useState<'sources' | 'presets' | 'settings'>('sources');
  const [appearance] = useAppearance();
  // Count source changes (from any app) for "Keep most-used sources in front".
  const curSource = state.zone?.source;
  useEffect(() => { if (host && curSource) recordUse(host, curSource); }, [host, curSource]);
  // "Choose and reorder sources…" in the source menu opens Settings at the Sources group.
  useEffect(() => {
    const go = (e: Event) => {
      const id = (e as CustomEvent<string>).detail ?? 'settings-sources';
      setResultsFor(null); setTab('settings');
      setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    };
    window.addEventListener('streamsorcerer:open-settings', go);
    return () => window.removeEventListener('streamsorcerer:open-settings', go);
  }, []);

  const connect = (h: string) => { localStorage.setItem(HOST_KEY, h); setHost(h); };
  // Web app behind a relay pinned to one streamer: connect straight away.
  useEffect(() => { if (!host) pinnedDevice().then((d) => { if (d) connect(d); }); }, []);
  const forget = () => { localStorage.removeItem(HOST_KEY); setHost(null); };

  const art = host ? resolveArtUrl(host, state.playState?.metadata?.art_url ?? state.nowPlaying?.display?.art_url) : undefined;
  const artColor = useArtColor(art);

  if (!host || (!client) || (status === 'disconnected' && error)) {
    return <>{about.open && <AboutPanel onClose={about.close} />}<ConnectScreen initial={host ?? ''} error={error} onConnect={connect} /></>;
  }

  const live = status === 'connected';
  const tint = appearance.albumTint && artColor ? { ['--accent' as string]: artColor } : undefined;
  return (
    <div className="app" style={tint}>
      {about.open && <AboutPanel onClose={about.close} />}
      <header className="top">
        <DeviceMenu name={state.info?.name ?? host} model={state.info?.model} host={host} status={status} onChange={forget} onAbout={about.show} />
        <SearchBox api={search} run={run} onShowAll={setResultsFor} nothingEnabled={searchOff} />
        <div className="top-end">
          <button
            className={`btn-icon power ${state.zone?.power ? 'on' : ''}`} disabled={!live}
            aria-label={state.zone?.power ? 'Standby' : 'Power on'} title={state.zone?.power ? 'On · click for standby' : 'Standby · click to turn on'}
            onClick={() => client && run(state.zone?.power ? client.standby() : client.powerOn())}
          ><IconPower size={18} /></button>
        </div>
      </header>

      {!live && <ReconnectBanner status={status} host={host} onRetry={() => { client.disconnect(); client.connect().catch(() => {}); }} onChange={forget} />}

      {client && (state.zone && live
        ? <NowPlayingPanel client={client} state={state} host={host} run={run} artColor={artColor} />
        : <SkeletonPanel />)}

      <nav className="tabs" role="tablist">
        {(['sources', 'presets', 'settings'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t && !resultsFor} className={tab === t && !resultsFor ? 'on' : ''} onClick={() => { setResultsFor(null); setTab(t); }}>{t[0].toUpperCase() + t.slice(1)}</button>
        ))}
      </nav>
      <main className={(tab === 'sources' || tab === 'settings') && !resultsFor ? 'pane bare' : 'pane'}>
        {resultsFor && <SearchResults api={search} run={run} query={resultsFor} onQuery={setResultsFor} onClose={() => setResultsFor(null)} />}
        {!resultsFor && client && tab === 'sources' && <Sources client={client} state={state} host={host} run={run} />}
        {!resultsFor && client && tab === 'presets' && <Presets client={client} state={state} host={host} run={run} />}
        {!resultsFor && client && tab === 'settings' && <Settings client={client} state={state} host={host} run={run} search={search} />}
      </main>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function DeviceMenu({ name, model, host, status, onChange, onAbout }: { name: string; model?: string; host: string; status: string; onChange(): void; onAbout(): void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!(e.target as Element).closest('.device')) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', close); window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="device">
      <button className="device-btn" aria-haspopup="menu" aria-expanded={open} title={[name, model].filter(Boolean).join(' · ')} onClick={() => setOpen(!open)}>
        <span className={`dot ${status}`} aria-label={status} />
        <span className="device-name">{name}</span>
        {status !== 'connected' && <span className="device-status">{status}…</span>}
        <IconChevronDown size={14} />
      </button>
      {open && (
        <div className="menu device-menu" role="menu">
          <div className="menu-head"><strong>{name}</strong><span className="muted small">{[model, host].filter(Boolean).join(' · ')}</span></div>
          <div className="menu-sep" />
          <button role="menuitem" className="menu-item" onClick={() => { setOpen(false); onChange(); }}>Change device…</button>
          <button role="menuitem" className="menu-item" onClick={() => { setOpen(false); onAbout(); }}>About StreamSorcerer</button>
        </div>
      )}
    </div>
  );
}

function ReconnectBanner({ status, host, onRetry, onChange }: { status: string; host: string; onRetry(): void; onChange(): void }) {
  const first = status === 'connecting';
  return (
    <div className="banner" role="status">
      {first ? <span className="spinner" aria-hidden /> : <IconWifiOff size={18} />}
      <div><b>{first ? `Connecting to ${host}…` : 'Can’t reach your streamer.'}</b>
        {!first && <> Trying again automatically. Check that it’s on and on the same network.</>}</div>
      <div className="banner-actions">
        <button className="btn secondary" onClick={onChange}>Change device</button>
        {!first && <button className="btn primary" onClick={onRetry}>Retry now</button>}
      </div>
    </div>
  );
}

function SkeletonPanel() {
  return (
    <section className="now skeleton" aria-busy="true" aria-label="Loading">
      <div className="art sk" />
      <div className="meta2">
        <div><div className="sk" style={{ width: 110, height: 10 }} /><div className="sk" style={{ width: '70%', height: 28, marginTop: 14 }} />
          <div className="sk" style={{ width: '45%', height: 14, marginTop: 12 }} /><div className="sk" style={{ width: '35%', height: 14, marginTop: 8 }} /></div>
        <div className="transport">
          <button className="btn-icon" disabled aria-label="Previous"><IconPrev /></button>
          <button className="play" disabled aria-label="Play"><IconPlay size={26} /></button>
          <button className="btn-icon" disabled aria-label="Next"><IconNext /></button>
        </div>
      </div>
    </section>
  );
}

function ConnectScreen({ initial, error, onConnect }: { initial: string; error: string | null; onConnect(h: string): void }) {
  const [v, setV] = useState(initial);
  const [found, setFound] = useState<FoundStreamer[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const search = () => {
    setSearching(true); setSearchError(null);
    discoverStreamers().then(setFound, (e) => setSearchError(String(e?.message ?? e))).finally(() => setSearching(false));
  };
  useEffect(search, []);
  return (
    <div className="connect">
      <h1>StreamSorcerer</h1>
      <p className="muted tagline">Unofficial remote for Cambridge Audio streamers</p>
      <div className="found">
        <div className="row"><strong>Streamers on your network</strong>
          <button className="link" onClick={search} disabled={searching}>{searching ? <><span className="spinner sm" aria-hidden /> Searching…</> : 'Search again'}</button></div>
        {found?.map((f) => (
          <button key={f.host} className="device-pick" onClick={() => onConnect(f.host)}>
            <span>{f.name}</span><span className="muted small">{f.model} · {f.host}</span>
          </button>
        ))}
        {found && found.length === 0 && !searching && <p className="muted small">None found. Streamers on another VLAN need an mDNS reflector, or enter the address below.</p>}
        {searchError && <p className="muted small">Search isn't available here ({searchError}).</p>}
      </div>
      <p className="muted">Or enter its IP address or hostname. You'll find it in the StreamMagic app under Settings.</p>
      <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) onConnect(v.trim()); }}>
        <input autoFocus placeholder="10.0.20.12" value={v} onChange={(e) => setV(e.target.value)} />
        <button type="submit" className="btn primary">Connect</button>
      </form>
      {error && <p className="error">Couldn't connect: {error}</p>}
      {!isTauri && <p className="muted small">Browser mode: commands go through the StreamSorcerer relay on this server.</p>}
    </div>
  );
}

type Run = (p: Promise<unknown> | undefined) => void;

/** Range input that only sends to the device when the user lets go. */
function CommitSlider({ value, onCommit, ...rest }: { value: number; onCommit(v: number): void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [drag, setDrag] = useState<number | null>(null);
  const commit = () => { if (drag !== null) { onCommit(drag); setDrag(null); } };
  return <input type="range" {...rest} value={drag ?? value} onChange={(e) => setDrag(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />;
}
interface PanelProps { client: StreamMagicClient; state: DeviceState; run: Run }

const fmt = (s?: number) => (s === undefined ? '--:--' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

function NowPlayingPanel({ client, state, host, run, artColor }: PanelProps & { host: string; artColor: string | null }) {
  const ps = state.playState;
  const np = state.nowPlaying;
  const md = ps?.metadata ?? {};
  const playing = ps?.state === 'play' && np?.state !== 'PROMPT' && np?.state !== 'NO_SIGNAL';
  useTick(playing);
  // When the device reports its allowed controls, follow them exactly (an empty list means none).
  const controls = state.nowPlaying?.controls ? new Set<string>(state.nowPlaying.controls) : null;
  const can = (c: string) => !controls || controls.has(c);
  const idle = np?.state === 'PROMPT' || np?.state === 'NO_SIGNAL';
  const pos = client.livePosition();
  const dur = md.duration ?? np?.display?.progress?.duration;
  const art = resolveArtUrl(host, md.art_url ?? np?.display?.art_url);
  const source = state.sources.find((s) => s.id === state.zone?.source) ?? np?.source;
  const SrcIcon = sourceIcon(source?.id ?? '', source?.name);
  const glow = artColor ? { ['--art-color' as string]: artColor } : undefined;
  if (client.inStandby) {
    return (
      <section className="now standby">
        <div className="art art-empty"><IconPower size={40} /></div>
        <div className="meta2">
          <div>
            <div className="overline">Standby</div>
            <h2 className="title">{state.nowPlaying?.prompt?.text ?? 'Your streamer is in standby'}</h2>
            <div className="album">{state.nowPlaying?.listening_on ?? state.info?.name}</div>
            <button className="btn primary" style={{ marginTop: 18 }} onClick={() => run(client.powerOn())}><IconPower size={16} /> Turn on</button>
          </div>
        </div>
      </section>
    );
  }
  const quality = formatQuality(md, np?.display);
  const title = md.title ?? np?.display?.line1 ?? md.name;
  const artist = md.artist ?? np?.display?.line2;
  const album = md.album ?? md.station ?? np?.display?.line3;
  const shuffleOn = !!ps?.mode_shuffle && ps.mode_shuffle !== 'off';
  const repeat = ps?.mode_repeat ?? 'off';
  const why = 'This source doesn’t support it';

  return (
    <section className="now" style={glow}>
      <div className="now-glow" aria-hidden />
      <div className="art">{art ? <img key={art} src={art} alt="" /> : <div className="art-empty"><SrcIcon size={56} /></div>}</div>
      <div className="meta2">
        <div className="meta-text">
          <div className="overline"><SrcIcon size={14} />{source?.name ?? state.zone?.source ?? ''}</div>
          {np?.state === 'PROMPT' && np.prompt ? (
            <><h2 className="title">{source?.name ?? ''}</h2><div className="prompt">{np.prompt.text}</div></>
          ) : np?.state === 'NO_SIGNAL' ? (
            <><h2 className="title">{np.display?.line1 ?? source?.name}</h2><div className="prompt">{np.display?.format ?? 'No signal'}</div></>
          ) : (
            <>
              <h2 className="title">{title ?? 'Nothing playing'}</h2>
              {artist && <div className="artist">{artist}</div>}
              {album && <div className="album">{album}</div>}
            </>
          )}
          {!idle && quality && <div className="quality">{quality}</div>}
        </div>

        <Volume client={client} state={state} run={run} />

        {!idle && dur ? (
          <div className="progress">
            <Seek value={pos ?? 0} max={dur} disabled={!can('seek')} onCommit={(v) => run(client.seek(v))} />
            <div className="times"><span>{fmt(pos)}</span><span>−{fmt(Math.max(0, dur - (pos ?? 0)))}</span></div>
          </div>
        ) : !idle && title ? <div className="progress"><div className="seek live" /><div className="times"><span>Live</span></div></div> : null}

        <div className="transport">
          <button className={`btn-icon ${shuffleOn ? 'on' : ''}`} disabled={!can('toggle_shuffle')} aria-pressed={shuffleOn}
            aria-label="Shuffle" title={can('toggle_shuffle') ? 'Shuffle' : `Shuffle · ${why}`} onClick={() => run(client.setShuffle('toggle'))}><IconShuffle /></button>
          <button className="btn-icon" disabled={!can('track_previous')} aria-label="Previous" title={can('track_previous') ? 'Previous' : `Previous · ${why}`} onClick={() => run(client.previous())}><IconPrev /></button>
          <button className="play" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'} disabled={!can('play_pause') && !can('play') && !can('pause')}
            onClick={() => run(client.togglePlay())}>{playing ? <IconPause size={26} /> : <IconPlay size={26} />}</button>
          <button className="btn-icon" disabled={!can('track_next')} aria-label="Next" title={can('track_next') ? 'Next' : `Next · ${why}`} onClick={() => run(client.next())}><IconNext /></button>
          <button className={`btn-icon ${repeat !== 'off' ? 'on' : ''}`} disabled={!can('toggle_repeat')} aria-pressed={repeat !== 'off'}
            aria-label={`Repeat: ${repeat}`} title={`Repeat: ${repeat}`} onClick={() => run(client.setRepeat('toggle'))}>
            <IconRepeat />{repeat === 'one' && <span className="badge1">1</span>}</button>
        </div>
      </div>
    </section>
  );
}

/** Progress bar: shows the position, seeks on release. */
function Seek({ value, max, disabled, onCommit }: { value: number; max: number; disabled?: boolean; onCommit(v: number): void }) {
  const [drag, setDrag] = useState<number | null>(null);
  const v = drag ?? value;
  const commit = () => { if (drag !== null) { onCommit(drag); setDrag(null); } };
  return (
    <input type="range" className="seek" aria-label="Position" min={0} max={max} value={v} disabled={disabled}
      style={{ ['--p' as string]: `${(v / max) * 100}%` }}
      onChange={(e) => setDrag(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
  );
}

function Volume({ client, state, run }: PanelProps) {
  const z = state.zone;
  const preAmp = z?.pre_amp_mode;
  const stepOnly = !preAmp && z?.cbus && z.cbus !== 'off';
  if (!preAmp && !stepOnly) {
    return (
      <div className="vol-side">
        <button className="chip-note" title="Turn on Pre-Amp mode in Settings to control volume here"
          onClick={() => window.dispatchEvent(new CustomEvent('streamsorcerer:open-settings', { detail: 'settings-sound' }))}>
          Volume: amplifier controlled ›
        </button>
      </div>
    );
  }
  if (stepOnly) {
    return (
      <div className="vol-side steps">
        <button className="btn-icon" aria-label="Volume down" onClick={() => run(client.volumeStep(-1))}>−</button>
        <span className="muted small">Volume</span>
        <button className="btn-icon" aria-label="Volume up" onClick={() => run(client.volumeStep(1))}>+</button>
      </div>
    );
  }
  return (
    <div className="vol-side">
      <VolumeRing value={z?.volume_percent ?? 0} db={z?.volume_db} muted={z?.mute}
        onCommit={(v) => run(client.setVolume(v))} onMute={() => run(client.setMute(!z?.mute))} />
    </div>
  );
}

function Sources({ client, state, host, run }: PanelProps & { host: string }) {
  const { ordered } = useSourceOrder(host, state.sources.filter((s) => s.ui_selectable !== false));
  return <SourceRail host={host} sources={ordered} active={state.zone?.source} onSelect={(id) => run(client.setSource(id))} />;
}

function Presets({ client, state, host, run }: PanelProps & { host: string }) {
  const presets = state.presets?.presets ?? [];
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  return (
    <>
      <div className="preset-grid">
        {presets.map((p) => (
          <button key={p.id} className={`preset ${p.is_playing ? 'on' : ''}`} onClick={() => run(client.recallPreset(p.id))}>
            {p.art_url ? <img src={resolveArtUrl(host, p.art_url)} alt="" /> : <span className="preset-num">{p.id}</span>}
            <span className="preset-text"><span className="preset-name">{p.name}</span><span className="muted small">{p.type}</span></span>
            {p.is_playing && <span className="playing-tag">Playing</span>}
          </button>
        ))}
        {presets.length === 0 && <p className="muted">No presets saved. Save them from the StreamMagic app for now.</p>}
      </div>
      <form className="radio" onSubmit={(e) => { e.preventDefault(); if (url) run(client.playRadioUrl(name || url, url)); }}>
        <div className="muted small">Play an internet radio stream</div>
        <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="https://stream.example.com/live.mp3" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button type="submit" className="btn primary" disabled={!url}>Play</button>
      </form>
    </>
  );
}

const MODES = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] as const;

function AppearanceGroup() {
  const [a, set] = useAppearance();
  return (
    <Group title="Appearance">
      <SettingRow title="Mode"><Segmented<Mode> label="Mode" value={a.mode} options={MODES} onChange={(mode) => set({ mode })} /></SettingRow>
      <SettingRow title="Accent color">
        <div className="swatches" role="radiogroup" aria-label="Accent color">
          {ACCENTS.map((c) => (
            <button key={c.id} role="radio" aria-checked={a.accent === c.id} aria-label={c.name} title={c.name}
              className={`swatch ${a.accent === c.id ? 'on' : ''}`} style={{ background: c.color }} onClick={() => set({ accent: c.id })} />
          ))}
        </div>
      </SettingRow>
      <SettingRow title="Tint from album art" hint="Borrow the accent color from what’s playing">
        <Switch label="Tint from album art" checked={a.albumTint} onChange={(albumTint) => set({ albumTint })} />
      </SettingRow>
    </Group>
  );
}

/** Gives each settings card its offset inside the page, so one shared gradient lines up across all cards. */
function useSharedGlow() {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!el) return;
    const place = () => {
      const box = el.getBoundingClientRect();
      el.style.setProperty('--sw', `${box.width}px`); el.style.setProperty('--sh', `${box.height}px`);
      el.querySelectorAll<HTMLElement>('.sgroup-card').forEach((c) => {
        const r = c.getBoundingClientRect();
        c.style.setProperty('--ox', `${r.left - box.left + 1}px`); c.style.setProperty('--oy', `${r.top - box.top + 1}px`);
      });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el); el.querySelectorAll('.sgroup-card').forEach((c) => ro.observe(c));
    const mo = new MutationObserver(() => { el.querySelectorAll('.sgroup-card').forEach((c) => ro.observe(c)); place(); });
    mo.observe(el, { childList: true, subtree: true });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [el]);
  return setEl;
}

function Settings({ client, state, host, run, search }: PanelProps & { host: string; search: SearchApi }) {
  const a = state.audio;
  const z = state.zone;
  const bands = a?.user_eq?.bands ?? [];
  const autoPD = state.power?.auto_power_down;
  const ref = useSharedGlow();
  return (
    <div className="settings" ref={ref}>
      <div className="settings-col">
      <AppearanceGroup />

      <Group title="Sound" id="settings-sound">
        <SettingRow title="Pre-Amp mode" hint="Control volume from this app">
          <Switch label="Pre-Amp mode" checked={!!z?.pre_amp_mode} onChange={(v) => run(client.setPreAmp(v))} />
        </SettingRow>
        {a?.volume_limit_percent !== undefined && z?.pre_amp_mode && (
          <SettingRow title="Volume limit" hint={`${a.volume_limit_percent}%`}>
            <CommitSlider className="slider" min={1} max={100} value={a.volume_limit_percent} onCommit={(v) => run(client.setVolumeLimit(v))} />
          </SettingRow>
        )}
        {a?.balance !== undefined && (
          <SettingRow title="Balance" hint={a.balance === 0 ? 'Centre' : a.balance < 0 ? `Left ${-a.balance}` : `Right ${a.balance}`}>
            <CommitSlider className="slider" min={-15} max={15} value={a.balance} onCommit={(v) => run(client.setBalance(v))} />
          </SettingRow>
        )}
        {a?.tilt_eq && (
          <SettingRow title="Room correction">
            <Switch label="Room correction" checked={a.tilt_eq.enabled} onChange={(v) => run(client.setRoomCorrection(v))} />
          </SettingRow>
        )}
        {a?.user_eq && (
          <>
            <SettingRow title="Equaliser">
              <Switch label="Equaliser" checked={a.user_eq.enabled} onChange={(v) => run(client.setEqEnabled(v))} />
            </SettingRow>
            {a.user_eq.enabled && (
              <div className="eq">
                <div className="row wrap">
                  {Object.keys(EQ_PRESETS).map((k) => (
                    <button key={k} className="chip" onClick={() => run(client.setEqPreset(k))}>{k === 'tv' ? 'TV' : k.replace('_', ' ')}</button>
                  ))}
                </div>
                <div className="bands">
                  {bands.map((b) => (
                    <div key={b.index} className="band">
                      <CommitSlider className="slider vertical" aria-label={`${b.freq} Hz`}
                        min={-6} max={3} step={0.1} value={b.gain ?? 0}
                        onCommit={(v) => run(client.setEqBands([{ index: b.index, gain: v }]))}
                      />
                      <span className="small num">{(b.gain ?? 0).toFixed(1)}</span>
                      <span className="muted small">{b.freq && b.freq >= 1000 ? `${b.freq / 1000}k` : b.freq}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </Group>

      </div>
      <div className="settings-col">
      {(state.display || state.power || (state.audioOutput?.outputs && state.audioOutput.outputs.length > 1)) && (
        <Group title="Display & power">
          {state.display && (
            <SettingRow title="Front panel brightness">
              <Segmented<DisplayBrightness> label="Front panel brightness" value={state.display.brightness}
                options={[['bright', 'Bright'], ['dim', 'Dim'], ['off', 'Off']]} onChange={(v) => run(client.setDisplayBrightness(v))} />
            </SettingRow>
          )}
          {state.power && (
            <>
              <SettingRow title="Standby mode" hint="Eco turns the network off, so this app can’t wake it">
                <Segmented<'NETWORK' | 'ECO_MODE'> label="Standby mode" value={(state.power.standby_mode ?? 'NETWORK') as 'NETWORK' | 'ECO_MODE'}
                  options={[['NETWORK', 'Network'], ['ECO_MODE', 'Eco']]} onChange={(v) => run(client.setStandbyMode(v))} />
              </SettingRow>
              <SettingRow title="Auto power down">
                <select className="select" value={String(autoPD ?? 1200)} onChange={(e) => run(client.setAutoPowerDown(Number(e.target.value)))}>
                  {[[0, 'Off'], [600, '10 min'], [1200, '20 min'], [1800, '30 min'], [3600, '1 hour'], [7200, '2 hours']]
                    .concat(autoPD !== undefined && ![0, 600, 1200, 1800, 3600, 7200].includes(autoPD) ? [[autoPD, `${Math.round(autoPD / 60)} min`]] : [])
                    .map(([v, l]) => <option key={v} value={String(v)}>{l}</option>)}
                </select>
              </SettingRow>
            </>
          )}
          {state.audioOutput?.outputs && state.audioOutput.outputs.length > 1 && (
            <SettingRow title="Audio output">
              <select className="select" value={z?.audio_output ?? ''} onChange={(e) => run(client.setAudioOutput(e.target.value))}>
                {state.audioOutput.outputs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </SettingRow>
          )}
        </Group>
      )}

      <Group title="Network"><div className="group-pad"><NetworkPane client={client} network={state.network} /></div></Group>

      {isTauri && <Group title="Menu bar"><TraySetting /></Group>}

      {state.update?.update_available && <p className="notice">A firmware update is available. Install it from the StreamMagic app.</p>}
      </div>

      <SourcesGroup client={client} state={state} host={host} run={run} search={search} />

      <Group title="Media servers" id="settings-search"><MediaServersPane api={search} /></Group>

      <div className="about muted small span-all">
        <div>StreamSorcerer · {state.info?.model} · API {state.info?.api}
          <button className="link about-link" onClick={() => window.dispatchEvent(new Event('streamsorcerer:about'))}>About</button></div>
        <div>Not affiliated with or endorsed by Cambridge Audio. StreamMagic is a trademark of Cambridge Audio.</div>
      </div>
    </div>
  );
}

const SIGNAL_POLL_MS = 3000;
const SIGNAL_SAMPLES = 4; // ~10 s of smoothing so the bars don't flicker

function NetworkPane({ client, network }: { client: StreamMagicClient; network: DeviceState['network'] }) {
  const wifi = network?.type === 'wifi';
  const [link, setLink] = useState<WirelessLink>();
  const [samples, setSamples] = useState<number[]>([]);

  useEffect(() => {
    if (!wifi) return;
    let alive = true;
    const poll = async () => {
      try {
        const cur = await client.getWirelessLink();
        if (!alive || !cur) return;
        setLink(cur);
        if (typeof cur.signal === 'number') setSamples((p) => [...p, cur.signal as number].slice(-SIGNAL_SAMPLES));
      } catch { /* older firmware: fall back to signal_bars */ }
    };
    poll();
    const t = setInterval(poll, SIGNAL_POLL_MS);
    return () => { alive = false; clearInterval(t); };
  }, [client, wifi]);

  if (!network) return null;
  const score = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : undefined;
  const q = wifi ? signalQuality({ score, bars: network.signal_bars }) : undefined;
  const details = [describeBand(link?.frequency), link?.encryption && link.encryption.split('-')[0].toUpperCase(),
    link?.bssid && `BSSID ${link.bssid}`].filter(Boolean).join(' · ');

  return (
    <section className="network">
      <div className="net-row">
        <span>{wifi ? <>Wi-Fi “{network.name}”</> : 'Ethernet'}</span>
        {q && <SignalMeter q={q} />}
      </div>
      {q?.score !== undefined && (
        <div className="muted small">
          Signal strength {q.score}%
        </div>
      )}
      {details && <div className="muted small">{details}</div>}
      <div className="muted small">
        {network.ipv4 ?? 'No IP address'}
        {network.internet === false ? <span className="warn"> · No internet connection</span> : network.internet ? ' · Internet OK' : ''}
      </div>
    </section>
  );
}

function SignalMeter({ q }: { q: SignalQuality }) {
  return (
    <span className="signal" title={q.score !== undefined ? `Signal strength ${q.score}%` : 'Signal strength'}
      aria-label={`Wi-Fi signal ${q.label}, ${q.level} of 5 bars`}>
      <span className="bars" aria-hidden>
        {[1, 2, 3, 4, 5].map((i) => (
          <i key={i} style={{ height: `${4 + i * 3}px`, background: i <= q.level ? q.color : undefined }} />
        ))}
      </span>
      <span className="signal-label" style={{ color: q.level <= 2 ? q.color : undefined }}>{q.label}</span>
    </span>
  );
}

function TraySetting() {
  const [on, setOn] = useState(() => localStorage.getItem(TRAY_TITLE_KEY) !== 'off');
  return (
    <SettingRow title="Show the current track in the menu bar">
      <Switch label="Show the current track in the menu bar" checked={on} onChange={(v) => { localStorage.setItem(TRAY_TITLE_KEY, v ? 'on' : 'off'); setOn(v); }} />
    </SettingRow>
  );
}

/** One table: order, name, shown on the streamer, in global search, TV optimised.
 *  Order is kept on this computer; visibility and names are saved on the streamer. */
function SourcesGroup({ client, state, host, run, search }: PanelProps & { host: string; search: SearchApi }) {
  const shown = state.sources.filter((s) => s.ui_selectable !== false);
  const { ordered, prefs } = useSourceOrder(host, shown);
  const hidden = state.sources.filter((s) => s.ui_selectable === false);
  const ids = ordered.map((s) => s.id);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const hasTv = state.sources.some((s) => s.tv_optimised !== undefined && s.tv_optimised !== 'fixed_off');
  const row = (src: Source, i: number, movable: boolean) => (
    <div key={src.id} role="row" className={`st-row ${movable ? '' : 'off'} ${dragId === src.id ? 'dragging' : ''} ${over === src.id && dragId !== src.id ? 'drop' : ''}`}
      tabIndex={movable ? 0 : -1} draggable={movable}
      onDragStart={(e) => { setDragId(src.id); e.dataTransfer.setData('text/plain', src.id); }}
      onDragEnd={() => { setDragId(null); setOver(null); }}
      onDragOver={(e) => { if (movable) { e.preventDefault(); setOver(src.id); } }}
      onDrop={(e) => { e.preventDefault(); if (dragId && dragId !== src.id) moveSource(host, ids, dragId, ids.filter((x) => x !== dragId).indexOf(src.id) + (ids.indexOf(dragId) < i ? 1 : 0)); setDragId(null); setOver(null); }}
      onKeyDown={(e) => { if (movable && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveSource(host, ids, src.id, i + (e.key === 'ArrowDown' ? 1 : -1)); } }}>
      <SourceCells client={client} src={src} run={run} search={search} movable={movable} hasTv={hasTv} />
    </div>
  );
  return (
    <section className="sgroup span-all" id="settings-sources">
      <h3>Sources</h3>
      <div className="sgroup-card">
        <SettingRow title="Keep most-used sources in front" hint="Sorts by use over the last 30 days. Sources you drag into place stay put.">
          {(prefs.order.length > 0 || prefs.pinned.length > 0) && <button className="btn secondary sm" onClick={() => resetOrder(host)}>Reset order</button>}
          <Switch label="Keep most-used sources in front" checked={prefs.auto} onChange={(v) => setAuto(host, v)} />
        </SettingRow>
        <div className={`stable ${hasTv ? 'with-tv' : ''}`} role="table" aria-label="Sources">
          <div role="row" className="st-row st-head">
            <span /><span role="columnheader">Source</span>
            <span role="columnheader" title="Shown in the source list on the streamer and in this app">On the streamer</span>
            <span role="columnheader">In global search</span>
            {hasTv && <span role="columnheader" title="Lower latency for lip sync">TV optimised</span>}
          </div>
          {ordered.map((src, i) => row(src, i, true))}
          {hidden.map((src, i) => row(src, i, false))}
        </div>
        <div className="srow sub"><span className="muted small">Drag rows to reorder the source bar (or focus a row and press ⌥↑ ⌥↓). Hidden sources still work from their own apps (AirPlay, Cast, Roon…).</span></div>
      </div>
    </section>
  );
}

function SourceCells({ client, src, run, search, movable, hasTv }: { client: StreamMagicClient; src: Source; run: Run; search: SearchApi; movable: boolean; hasTv: boolean }) {
  const [name, setName] = useState<string | null>(null);
  const commitName = () => {
    if (name === null) return;
    const v = name.trim() || src.default_name || src.name;
    setName(null);
    if (v !== src.name) run(client.setSourceSettings(src.id, { name: v }));
  };
  const Icon = sourceIcon(src.id, src.name);
  const sid = SEARCH_FOR_SOURCE[src.id];
  const { settings, setSettings } = search;
  const renamed = src.nameable && src.default_name && src.name !== src.default_name;
  return (
    <>
      <span className="grip" aria-hidden>{movable && <IconGrip size={16} />}</span>
      <span className="st-name">
        <span className="st-icon"><Icon size={18} /></span>
        {src.nameable ? (
          <input className="source-name" aria-label={`Name for ${src.default_name ?? src.name}`} value={name ?? src.name} onChange={(e) => setName(e.target.value)}
            onBlur={commitName} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setName(null); }} />
        ) : <span className="source-name fixed">{src.name}</span>}
        {renamed && <button className="link small" onClick={() => run(client.setSourceSettings(src.id, { name: src.default_name! }))}>Reset</button>}
      </span>
      <span role="cell"><Switch label={`Show ${src.name} on the streamer`} checked={src.ui_selectable !== false}
        onChange={(v) => run(client.setSourceSettings(src.id, { ui_selectable: v }))} /></span>
      <span role="cell">
        {sid ? <Switch label={`Include ${src.name} in global search`} checked={settings.sources[sid]}
          onChange={(v) => setSettings({ ...settings, sources: { ...settings.sources, [sid]: v } })} />
          : <span className="muted small" title={NOT_SEARCHABLE.has(src.id) ? 'Searching this service isn’t supported yet' : 'Inputs and casting have nothing to search'}>{NOT_SEARCHABLE.has(src.id) ? 'Not yet' : '—'}</span>}
      </span>
      {hasTv && <span role="cell">{src.tv_optimised !== undefined && src.tv_optimised !== 'fixed_off'
        ? <Switch label={`TV optimised for ${src.name}`} checked={src.tv_optimised === 'on'} onChange={(v) => run(client.setSourceSettings(src.id, { tv_optimised: v ? 'on' : 'off' }))} />
        : null}</span>}
    </>
  );
}
