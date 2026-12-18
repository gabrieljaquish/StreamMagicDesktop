import React, { useEffect, useState } from 'react';
import { resolveArtUrl, formatQuality, signalQuality, describeBand, EQ_PRESETS, type WirelessLink, type SignalQuality, type Source, type StreamMagicClient, type DeviceState, type DisplayBrightness } from '@streamsorcerer/smoip-client';
import { useDevice, useRunner, useTick } from './useDevice';
import { isTauri, discoverStreamers, pinnedDevice, type FoundStreamer } from './transport';
import { useTray, TRAY_TITLE_KEY } from './tray';
import { useSystemMedia } from './media';
import { useAboutPanel, AboutPanel } from './About';
import { useSearch, type SearchApi } from './useSearch';
import { SearchBox, SearchResults, SearchSourcesPane } from './Search';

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

  const connect = (h: string) => { localStorage.setItem(HOST_KEY, h); setHost(h); };
  // Web app behind a relay pinned to one streamer: connect straight away.
  useEffect(() => { if (!host) pinnedDevice().then((d) => { if (d) connect(d); }); }, []);
  const forget = () => { localStorage.removeItem(HOST_KEY); setHost(null); };

  if (!host || (!client) || (status === 'disconnected' && error)) {
    return <>{about.open && <AboutPanel onClose={about.close} />}<ConnectScreen initial={host ?? ''} error={error} onConnect={connect} /></>;
  }

  return (
    <div className="app">
      {about.open && <AboutPanel onClose={about.close} />}
      <header className="top">
        <div className="device">
          <span className={`dot ${status}`} title={status} />
          <strong>{state.info?.name ?? host}</strong>
          <span className="muted">{state.info?.model}{status !== 'connected' ? ` · ${status}…` : ''}</span>
        </div>
        <SearchBox api={search} run={run} onShowAll={setResultsFor} nothingEnabled={searchOff} />
        <div className="row">
          <button
            className={`icon ${state.zone?.power ? 'on' : ''}`}
            title={state.zone?.power ? 'Standby' : 'Power on'}
            onClick={() => client && run(state.zone?.power ? client.standby() : client.powerOn())}
          >⏻</button>
          <button className="link" onClick={forget}>Change device</button>
        </div>
      </header>

      {client && <NowPlayingPanel client={client} state={state} host={host} run={run} />}

      <nav className="tabs">
        {(['sources', 'presets', 'settings'] as const).map((t) => (
          <button key={t} className={tab === t && !resultsFor ? 'active' : ''} onClick={() => { setResultsFor(null); setTab(t); }}>{t[0].toUpperCase() + t.slice(1)}</button>
        ))}
      </nav>
      <main className="panel">
        {resultsFor && <SearchResults api={search} run={run} query={resultsFor} onQuery={setResultsFor} onClose={() => setResultsFor(null)} />}
        {!resultsFor && client && tab === 'sources' && <Sources client={client} state={state} run={run} />}
        {!resultsFor && client && tab === 'presets' && <Presets client={client} state={state} host={host} run={run} />}
        {!resultsFor && client && tab === 'settings' && <Settings client={client} state={state} run={run} search={search} />}
      </main>
      {toast && <div className="toast">{toast}</div>}
    </div>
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
          <button className="link" onClick={search} disabled={searching}>{searching ? 'Searching…' : 'Search again'}</button></div>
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
        <button type="submit">Connect</button>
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

function NowPlayingPanel({ client, state, host, run }: PanelProps & { host: string }) {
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
  if (client.inStandby) {
    return (
      <section className="now standby">
        <div className="art"><div className="art-empty">⏻</div></div>
        <div className="meta">
          <h2>{state.nowPlaying?.prompt?.text ?? 'Standby'}</h2>
          <div className="artist">{state.nowPlaying?.listening_on ?? state.info?.name}</div>
          <div><button className="primary" onClick={() => run(client.powerOn())}>Turn on</button></div>
        </div>
      </section>
    );
  }
  const quality = formatQuality(md, np?.display);

  return (
    <section className="now">
      <div className="art">{art ? <img src={art} alt="" /> : <div className="art-empty">♪</div>}</div>
      <div className="meta">
        <div className="muted small">{source?.name ?? state.zone?.source ?? ''}</div>
        {np?.state === 'PROMPT' && np.prompt ? (
          <><h2>{source?.name ?? ''}</h2><div className="prompt">{np.prompt.text}</div></>
        ) : np?.state === 'NO_SIGNAL' ? (
          <><h2>{np.display?.line1 ?? source?.name}</h2><div className="prompt">{np.display?.format ?? 'No signal'}</div></>
        ) : (
          <>
            <h2>{md.title ?? np?.display?.line1 ?? md.name ?? 'Nothing playing'}</h2>
            <div className="artist">{[md.artist ?? np?.display?.line2, md.album ?? md.station ?? np?.display?.line3].filter(Boolean).join(' — ')}</div>
          </>
        )}
        {!idle && quality && <div className="quality">{quality}</div>}

        {!idle && dur ? (
          <div className="progress">
            <span>{fmt(pos)}</span>
            <CommitSlider min={0} max={dur} value={pos ?? 0} disabled={!can('seek')} onCommit={(v) => run(client.seek(v))} />
            <span>{fmt(dur)}</span>
          </div>
        ) : null}

        <div className="transport">
          <button className={`icon ${ps?.mode_shuffle && ps.mode_shuffle !== 'off' ? 'on' : ''}`} disabled={!can('toggle_shuffle')}
            title="Shuffle" onClick={() => run(client.setShuffle('toggle'))}>⤮</button>
          <button className="icon" disabled={!can('track_previous')} title="Previous" onClick={() => run(client.previous())}>⏮</button>
          <button className="icon big" title={playing ? 'Pause' : 'Play'} disabled={!can('play_pause') && !can('play') && !can('pause')}
            onClick={() => run(client.togglePlay())}>{playing ? '⏸' : '▶'}</button>
          <button className="icon" disabled={!can('track_next')} title="Next" onClick={() => run(client.next())}>⏭</button>
          <button className={`icon ${ps?.mode_repeat && ps.mode_repeat !== 'off' ? 'on' : ''}`} disabled={!can('toggle_repeat')}
            title={`Repeat: ${ps?.mode_repeat ?? 'off'}`} onClick={() => run(client.setRepeat('toggle'))}>{ps?.mode_repeat === 'one' ? '🔂' : '🔁'}</button>
        </div>

        <Volume client={client} state={state} run={run} />
      </div>
    </section>
  );
}

function Volume({ client, state, run }: PanelProps) {
  const z = state.zone;
  const preAmp = z?.pre_amp_mode;
  const stepOnly = !preAmp && z?.cbus && z.cbus !== 'off';
  if (!preAmp && !stepOnly) {
    return (
      <div className="volume muted small">
        Volume is controlled by your amplifier. Turn on Pre-Amp mode in Settings to control it here.
      </div>
    );
  }
  const v = z?.volume_percent ?? 0;
  return (
    <div className="volume">
      <button className={`icon ${z?.mute ? 'on' : ''}`} title={z?.mute ? 'Unmute' : 'Mute'} onClick={() => run(client.setMute(!z?.mute))}>{z?.mute ? '🔇' : '🔊'}</button>
      <button className="icon" title="Volume down" onClick={() => run(client.volumeStep(-1))}>−</button>
      {preAmp && (
        <CommitSlider min={0} max={100} value={v} onCommit={(nv) => run(client.setVolume(nv))} />
      )}
      <button className="icon" title="Volume up" onClick={() => run(client.volumeStep(1))}>+</button>
      {preAmp && <span className="vol">{v}{z?.volume_db !== undefined ? <span className="muted small"> ({z.volume_db} dB)</span> : null}</span>}
    </div>
  );
}

function Sources({ client, state, run }: PanelProps) {
  const list = state.sources.filter((s) => s.ui_selectable !== false)
    .sort((a, b) => (a.preferred_order ?? 99) - (b.preferred_order ?? 99));
  return (
    <div className="grid">
      {list.map((s) => (
        <button key={s.id} className={`tile ${state.zone?.source === s.id ? 'active' : ''}`} onClick={() => run(client.setSource(s.id))}>
          {s.name}
        </button>
      ))}
      {list.length === 0 && <p className="muted">No sources reported.</p>}
    </div>
  );
}

function Presets({ client, state, host, run }: PanelProps & { host: string }) {
  const presets = state.presets?.presets ?? [];
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  return (
    <>
      <div className="list">
        {presets.map((p) => (
          <button key={p.id} className={`preset ${p.is_playing ? 'active' : ''}`} onClick={() => run(client.recallPreset(p.id))}>
            <span className="num">{p.id}</span>
            {p.art_url ? <img src={resolveArtUrl(host, p.art_url)} alt="" /> : <span className="thumb">♪</span>}
            <span className="pname">{p.name}</span>
            <span className="muted small">{p.type}</span>
          </button>
        ))}
        {presets.length === 0 && <p className="muted">No presets saved. Save them from the StreamMagic app for now.</p>}
      </div>
      <form className="radio" onSubmit={(e) => { e.preventDefault(); if (url) run(client.playRadioUrl(name || url, url)); }}>
        <div className="muted small">Play an internet radio stream</div>
        <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="https://stream.example.com/live.mp3" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button type="submit" disabled={!url}>Play</button>
      </form>
    </>
  );
}

function Settings({ client, state, run, search }: PanelProps & { search: SearchApi }) {
  const a = state.audio;
  const z = state.zone;
  const bands = a?.user_eq?.bands ?? [];
  return (
    <div className="settings">
      <label className="setting">
        <span>Pre-Amp mode <span className="muted small">(control volume from here)</span></span>
        <input type="checkbox" checked={!!z?.pre_amp_mode} onChange={(e) => run(client.setPreAmp(e.target.checked))} />
      </label>

      {state.power && (
        <>
          <label className="setting">
            <span>Standby mode <span className="muted small">(Eco turns the network off, so this app can't wake it)</span></span>
            <select value={state.power.standby_mode ?? 'NETWORK'} onChange={(e) => run(client.setStandbyMode(e.target.value as 'ECO_MODE' | 'NETWORK'))}>
              <option value="NETWORK">Network standby</option><option value="ECO_MODE">Eco</option>
            </select>
          </label>
          <label className="setting">
            <span>Auto power down</span>
            <select value={String(state.power.auto_power_down ?? 1200)} onChange={(e) => run(client.setAutoPowerDown(Number(e.target.value)))}>
              {[[0, 'Off'], [600, '10 min'], [1200, '20 min'], [1800, '30 min'], [3600, '1 hour'], [7200, '2 hours']]
                .concat(state.power.auto_power_down !== undefined && ![0, 600, 1200, 1800, 3600, 7200].includes(state.power.auto_power_down)
                  ? [[state.power.auto_power_down, `${Math.round(state.power.auto_power_down / 60)} min`]] : [])
                .map(([v, l]) => <option key={v} value={String(v)}>{l}</option>)}
            </select>
          </label>
        </>
      )}

      {a?.volume_limit_percent !== undefined && z?.pre_amp_mode && (
        <label className="setting">
          <span>Volume limit <span className="muted small">{a.volume_limit_percent}%</span></span>
          <CommitSlider min={1} max={100} value={a.volume_limit_percent} onCommit={(v) => run(client.setVolumeLimit(v))} />
        </label>
      )}

      {state.display && (
        <label className="setting">
          <span>Display brightness</span>
          <select value={state.display.brightness} onChange={(e) => run(client.setDisplayBrightness(e.target.value as DisplayBrightness))}>
            <option value="bright">Bright</option><option value="dim">Dim</option><option value="off">Off</option>
          </select>
        </label>
      )}

      {state.audioOutput?.outputs && state.audioOutput.outputs.length > 1 && (
        <label className="setting">
          <span>Audio output</span>
          <select value={z?.audio_output ?? ''} onChange={(e) => run(client.setAudioOutput(e.target.value))}>
            {state.audioOutput.outputs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
      )}

      {a?.balance !== undefined && (
        <label className="setting">
          <span>Balance <span className="muted small">{a.balance === 0 ? 'centre' : a.balance < 0 ? `L ${-a.balance}` : `R ${a.balance}`}</span></span>
          <CommitSlider min={-15} max={15} value={a.balance} onCommit={(v) => run(client.setBalance(v))} />
        </label>
      )}

      {a?.user_eq && (
        <div className="eq">
          <label className="setting">
            <span>Equaliser</span>
            <input type="checkbox" checked={a.user_eq.enabled} onChange={(e) => run(client.setEqEnabled(e.target.checked))} />
          </label>
          <div className="row wrap">
            {Object.keys(EQ_PRESETS).map((k) => (
              <button key={k} className="chip" disabled={!a.user_eq?.enabled} onClick={() => run(client.setEqPreset(k))}>{k === 'tv' ? 'TV' : k.replace('_', ' ')}</button>
            ))}
          </div>
          <div className="bands">
            {bands.map((b) => (
              <div key={b.index} className="band">
                <CommitSlider
                  min={-6} max={3} step={0.1} value={b.gain ?? 0} disabled={!a.user_eq?.enabled}
                  onCommit={(v) => run(client.setEqBands([{ index: b.index, gain: v }]))}
                />
                <span className="small">{(b.gain ?? 0).toFixed(1)}</span>
                <span className="muted small">{b.freq && b.freq >= 1000 ? `${b.freq / 1000}k` : b.freq}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {a?.tilt_eq && (
        <label className="setting">
          <span>Room correction</span>
          <input type="checkbox" checked={a.tilt_eq.enabled} onChange={(e) => run(client.setRoomCorrection(e.target.checked))} />
        </label>
      )}

      <SourcesPane client={client} sources={state.sources} run={run} />

      <SearchSourcesPane api={search} state={state} />

      {isTauri && <TraySetting />}

      {state.update?.update_available && <p className="notice">A firmware update is available. Install it from the StreamMagic app.</p>}

      <NetworkPane client={client} network={state.network} />

      <div className="about muted small">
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
    <label className="setting">
      <span>Show the current track in the menu bar</span>
      <input type="checkbox" checked={on} onChange={(e) => { localStorage.setItem(TRAY_TITLE_KEY, e.target.checked ? 'on' : 'off'); setOn(e.target.checked); }} />
    </label>
  );
}

/** Show/hide and rename inputs, like the StreamMagic app's Sources settings. */
function SourcesPane({ client, sources, run }: { client: StreamMagicClient; sources: Source[]; run: Run }) {
  const list = [...sources].sort((a, b) => (a.preferred_order ?? 99) - (b.preferred_order ?? 99));
  return (
    <div className="sources-pane">
      <div className="setting"><span>Sources</span><span className="muted small">Hidden sources stay usable from their own apps (AirPlay, Cast, Roon…)</span></div>
      {list.map((src) => <SourceRow key={src.id} client={client} src={src} run={run} />)}
    </div>
  );
}

function SourceRow({ client, src, run }: { client: StreamMagicClient; src: Source; run: Run }) {
  const [name, setName] = useState<string | null>(null);
  const commitName = () => {
    if (name === null) return;
    const v = name.trim() || src.default_name || src.name;
    setName(null);
    if (v !== src.name) run(client.setSourceSettings(src.id, { name: v }));
  };
  return (
    <div className="source-row">
      <input type="checkbox" title={src.ui_selectable ? 'Shown in the source list' : 'Hidden'} checked={src.ui_selectable !== false}
        onChange={(e) => run(client.setSourceSettings(src.id, { ui_selectable: e.target.checked }))} />
      {src.nameable ? (
        <input className="source-name" value={name ?? src.name} onChange={(e) => setName(e.target.value)}
          onBlur={commitName} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setName(null); }} />
      ) : <span className="source-name fixed">{src.name}</span>}
      <span className="muted small">{src.description && src.description !== src.name ? src.description : ''}</span>
      {src.nameable && src.default_name && src.name !== src.default_name
        ? <button className="link small" onClick={() => run(client.setSourceSettings(src.id, { name: src.default_name! }))}>Reset name</button>
        : <span />}
      {src.tv_optimised !== undefined && src.tv_optimised !== 'fixed_off' ? (
        <label className="small muted tv"><input type="checkbox" checked={src.tv_optimised === 'on'}
          onChange={(e) => run(client.setSourceSettings(src.id, { tv_optimised: e.target.checked ? 'on' : 'off' }))} /> TV optimised</label>
      ) : <span />}
    </div>
  );
}
