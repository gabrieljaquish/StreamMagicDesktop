import type {
  Audio, AudioOutput, ConnectionStatus, DeviceState, Display, DisplayBrightness, EQBand,
  Envelope, Info, StreamingService, UpnpDeviceInfo, NowPlaying, PlayState, PresetList, Source, StandbyMode, Update, ZoneState,
} from './types.js';
import { EQ_PRESETS } from './types.js';
import type { WirelessLink } from './signal.js';
import type { Transport } from './transport.js';

export const PATHS = {
  info: '/system/info',
  sources: '/system/sources',
  power: '/system/power',
  display: '/system/display',
  update: '/system/update',
  zoneState: '/zone/state',
  playState: '/zone/play_state',
  position: '/zone/play_state/position',
  nowPlaying: '/zone/now_playing',
  playControl: '/zone/play_control',
  audio: '/zone/audio',
  audioOutput: '/zone/audio/output',
  presets: '/presets/list',
  recallPreset: '/zone/recall_preset',
  radio: '/stream/radio',
  networkState: '/system/network/state',
  wireless: '/system/network/wireless',
  sleepTimer: '/system/sleep_timer',
  upnp: '/system/upnp',
  services: '/system/services',
} as const;

const ZONE = 'ZONE1';
type Params = Record<string, string | number | boolean>;

export class SmoipError extends Error {
  constructor(message: string, public code?: number, public result?: number) { super(message); }
}

export interface ClientOptions {
  /** Creates a fresh transport for each (re)connect. */
  transportFactory: () => Transport;
  requestTimeoutMs?: number;
  /** Reconnect automatically after an established connection drops. Default true. */
  autoReconnect?: boolean;
  /** How often to check the device is still answering, in ms. 0 disables. Default 30000. */
  heartbeatMs?: number;
}

type Listener = (state: DeviceState, status: ConnectionStatus) => void;

interface Pending { resolve(e: Envelope): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }

export function eqBandsToParam(bands: EQBand[]): string {
  const f = (v: unknown, digits?: number) =>
    v === undefined || v === null ? '' : digits !== undefined && typeof v === 'number' ? v.toFixed(digits) : String(v);
  return bands.map((b) => `${b.index},${f(b.filter)},${f(b.freq)},${f(b.gain, 1)},${f(b.q, 2)}`).join('|');
}

/**
 * StreamMagic client. Connects, loads all state, subscribes to every resource,
 * and keeps `state` current from the device's push updates.
 */
export class StreamMagicClient {
  state: DeviceState = { sources: [] };
  status: ConnectionStatus = 'disconnected';

  private transport?: Transport;
  private pending = new Map<string, Pending[]>();
  private listeners = new Set<Listener>();
  private wantConnected = false;
  private reconnectDelay = 500;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private readonly timeout: number;

  constructor(private opts: ClientOptions) {
    this.timeout = opts.requestTimeoutMs ?? 5000;
  }

  // ---------- events ----------
  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.state, this.status);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn(this.state, this.status);
  }

  private setStatus(s: ConnectionStatus) {
    this.status = s;
    this.emit();
  }

  // ---------- connection ----------
  async connect(): Promise<void> {
    this.wantConnected = true;
    clearTimeout(this.reconnectTimer);
    this.setStatus(this.status === 'reconnecting' ? 'reconnecting' : 'connecting');
    const t = this.opts.transportFactory();
    this.transport = t;
    await t.connect({
      onMessage: (text) => this.handleMessage(text),
      onClose: () => this.handleClose(t),
    });
    try {
      await this.loadAll();
      await this.subscribeAll();
    } catch (e) {
      await t.close();
      this.transport = undefined;
      this.setStatus('disconnected');
      throw e;
    }
    this.reconnectDelay = 500;
    this.startHeartbeat(t);
    this.setStatus('connected');
  }

  /** A half-open socket (Wi-Fi drop, device unplugged) never fires close, so probe it. */
  private startHeartbeat(t: Transport) {
    clearInterval(this.heartbeat);
    const every = this.opts.heartbeatMs ?? 30000;
    if (!every) return;
    this.heartbeat = setInterval(() => {
      if (this.transport !== t) { clearInterval(this.heartbeat); return; }
      this.request(PATHS.info).catch(() => {
        if (this.transport !== t) return;
        t.close().catch(() => {});
        this.handleClose(t);
      });
    }, every);
  }

  async disconnect(): Promise<void> {
    this.wantConnected = false;
    clearTimeout(this.reconnectTimer);
    clearInterval(this.heartbeat);
    const t = this.transport;
    this.transport = undefined;
    this.failAllPending(new SmoipError('Disconnected'));
    await t?.close();
    this.setStatus('disconnected');
  }

  private handleClose(t: Transport) {
    if (this.transport !== t) return;
    this.transport = undefined;
    clearInterval(this.heartbeat);
    this.failAllPending(new SmoipError('Connection closed'));
    if (this.wantConnected && this.opts.autoReconnect !== false) {
      this.setStatus('reconnecting');
      this.scheduleReconnect();
    } else {
      this.setStatus('disconnected');
    }
  }

  private scheduleReconnect() {
    this.reconnectTimer = setTimeout(async () => {
      try {
        await this.connect();
      } catch {
        if (!this.wantConnected) return;
        this.reconnectDelay = Math.min(this.reconnectDelay * 2, 30000);
        this.setStatus('reconnecting');
        this.scheduleReconnect();
      }
    }, this.reconnectDelay);
  }

  private failAllPending(err: Error) {
    for (const list of this.pending.values()) for (const p of list) { clearTimeout(p.timer); p.reject(err); }
    this.pending.clear();
  }

  // ---------- protocol ----------
  private handleMessage(text: string) {
    let msg: Envelope;
    try { msg = JSON.parse(text); } catch { return; }
    if (!msg || typeof msg.path !== 'string') return;

    if (msg.type === 'response') {
      const list = this.pending.get(msg.path);
      const p = list?.shift();
      if (p) {
        clearTimeout(p.timer);
        if (msg.result !== undefined && msg.result !== 200) {
          p.reject(new SmoipError(msg.params?.message ?? msg.message ?? 'Request failed', msg.params?.code, msg.result));
        } else {
          p.resolve(msg);
        }
      }
    }
    const data = msg.params?.data;
    if (data !== undefined && (msg.result === undefined || msg.result === 200)) this.apply(msg.path, data);
  }

  private apply(path: string, data: any) {
    const s = this.state;
    switch (path) {
      case PATHS.info: s.info = data as Info; break;
      case PATHS.sources: s.sources = (data?.sources ?? []) as Source[]; break;
      case PATHS.zoneState: s.zone = { ...s.zone, ...(data as ZoneState) }; break;
      case PATHS.playState:
        s.playState = data as PlayState;
        s.positionUpdatedAt = Date.now();
        break;
      case PATHS.position:
        // The CXN100 SE sometimes pushes an unrelated counter here (e.g. 124609 on a 128 s track).
        if (typeof data?.position === 'number' && s.playState &&
            !(s.playState.metadata?.duration && data.position > s.playState.metadata.duration + 2)) {
          s.playState = { ...s.playState, position: data.position };
          s.positionUpdatedAt = Date.now();
        }
        break;
      case PATHS.nowPlaying: s.nowPlaying = data as NowPlaying; s.nowPlayingUpdatedAt = Date.now(); break;
      case PATHS.audio: s.audio = data as Audio; break;
      case PATHS.audioOutput: s.audioOutput = data as AudioOutput; break;
      case PATHS.display: s.display = data as Display; break;
      case PATHS.update: s.update = data as Update; break;
      case PATHS.presets: s.presets = data as PresetList; break;
      case PATHS.power: s.power = data; break;
      case PATHS.networkState: s.network = data; break;
      case PATHS.sleepTimer: s.sleepTimer = data; break;
      default: return;
    }
    this.state = { ...s };
    this.emit();
  }

  private async send(path: string, params: Params = {}) {
    if (!this.transport) throw new SmoipError('Not connected');
    await this.transport.send(JSON.stringify({ path, params }));
  }

  /** Send a request and wait for the device's response on the same path. */
  async request<T = unknown>(path: string, params: Params = {}): Promise<T | undefined> {
    if (!this.transport) throw new SmoipError('Not connected');
    const env = await new Promise<Envelope>((resolve, reject) => {
      const timer = setTimeout(() => {
        const list = this.pending.get(path);
        const i = list?.indexOf(entry) ?? -1;
        if (i >= 0) list!.splice(i, 1);
        reject(new SmoipError(`Timed out waiting for ${path}`));
      }, this.timeout);
      const entry: Pending = { resolve, reject, timer };
      const list = this.pending.get(path) ?? [];
      list.push(entry);
      this.pending.set(path, list);
      this.send(path, params).catch((e) => { clearTimeout(timer); list.splice(list.indexOf(entry), 1); reject(e); });
    });
    return env.params?.data as T | undefined;
  }

  private async loadAll() {
    const required = [PATHS.info, PATHS.sources, PATHS.zoneState, PATHS.playState];
    const optional = [PATHS.nowPlaying, PATHS.audio, PATHS.audioOutput, PATHS.display, PATHS.update, PATHS.presets,
      PATHS.power, PATHS.networkState, PATHS.sleepTimer];
    await Promise.all(required.map((p) => this.request(p)));
    // Not every model supports every resource; don't fail the connection over these.
    await Promise.allSettled(optional.map((p) => this.request(p)));
  }

  private async subscribeAll() {
    const paths = [
      PATHS.info, PATHS.sources, PATHS.zoneState, PATHS.playState, PATHS.position, PATHS.nowPlaying,
      PATHS.audio, PATHS.audioOutput, PATHS.display, PATHS.update, PATHS.presets,
      PATHS.power, PATHS.networkState, PATHS.sleepTimer,
    ];
    // The device answers a subscribe with a normal response carrying current state. Wait for
    // those, or a stray subscribe response could be taken as the answer to a later command.
    await Promise.allSettled(paths.map((p) => this.request(p, { update: 100, zone: ZONE })));
  }

  /** True when the unit is in (network or eco) standby. */
  get inStandby(): boolean {
    const z = this.state.zone;
    return !!z && (z.power === false || z.source === 'IDLE');
  }

  private lastResync = 0;

  /**
   * Current position in seconds, interpolated while playing.
   * Two sources: now_playing.display.progress (right for streaming services, but not always pushed when the
   * track changes) and play_state.position (pushed often, but sometimes a bogus counter). Use the freshest one
   * that belongs to the current track and still fits inside it. If everything has run past the end of the
   * track while playing, our copy is stale: ask the device again (at most every 5 s) and hide the position
   * until it answers, rather than show a bar stuck at the end.
   */
  livePosition(now = Date.now()): number | undefined {
    const ps = this.state.playState;
    const playing = ps?.state === 'play';
    const dur = ps?.metadata?.duration ?? this.state.nowPlaying?.display?.progress?.duration;
    const since = (at?: number) => (playing && at ? Math.floor((now - at) / 1000) : 0);
    const prog = this.state.nowPlaying?.display?.progress;
    const candidates: { pos: number; at: number }[] = [];
    if (prog?.position !== undefined && this.state.nowPlayingUpdatedAt &&
        !(dur && prog.duration && Math.abs(prog.duration - dur) > 2)) { // progress from another track
      candidates.push({ pos: prog.position + since(this.state.nowPlayingUpdatedAt), at: this.state.nowPlayingUpdatedAt });
    }
    if (ps?.position !== undefined && !(dur && ps.position > dur + 2)) {
      candidates.push({ pos: ps.position + since(this.state.positionUpdatedAt), at: this.state.positionUpdatedAt ?? 0 });
    }
    candidates.sort((x, y) => y.at - x.at);
    const fits = candidates.find((c) => !dur || c.pos <= dur + 2);
    if (!fits) {
      if (candidates.length && playing) this.resyncPosition(now);
      return undefined;
    }
    return dur ? Math.min(fits.pos, dur) : fits.pos;
  }

  /** Re-read play state and now playing, throttled; used when our position has gone stale. */
  resyncPosition(now = Date.now()) {
    if (!this.transport || now - this.lastResync < 5000) return;
    this.lastResync = now;
    for (const p of [PATHS.playState, PATHS.nowPlaying]) this.request(p).catch(() => {});
  }

  // ---------- commands ----------
  powerOn() { return this.request(PATHS.power, { power: 'ON' }); }
  standby() { return this.request(PATHS.power, { power: 'NETWORK' }); }
  setStandbyMode(mode: StandbyMode) { return this.request(PATHS.power, { standby_mode: mode }); }
  setAutoPowerDown(seconds: number) { return this.request(PATHS.power, { auto_power_down: seconds }); }

  /** Note: the device unmutes on any volume change. */
  setVolume(percent: number) {
    const v = Math.max(0, Math.min(100, Math.round(percent)));
    return this.request(PATHS.zoneState, { zone: ZONE, volume_percent: v });
  }
  volumeStep(delta: number) { return this.request(PATHS.zoneState, { zone: ZONE, volume_step_change: delta }); }
  setMute(mute: boolean) { return this.request(PATHS.zoneState, { zone: ZONE, mute }); }
  setSource(id: string) { return this.request(PATHS.zoneState, { zone: ZONE, source: id }); }
  setPreAmp(enabled: boolean) { return this.request(PATHS.zoneState, { pre_amp_mode: enabled }); }

  private control(p: Params) { return this.request(PATHS.playControl, { match: 'none', zone: ZONE, ...p }); }
  play() { return this.control({ action: 'play' }); }
  pause() { return this.control({ action: 'pause' }); }
  togglePlay() { return this.control({ action: 'toggle' }); }
  stop() { return this.control({ action: 'stop' }); }
  next() { return this.control({ skip_track: 1 }); }
  previous() { return this.control({ skip_track: -1 }); }
  seek(seconds: number) { return this.request(PATHS.playControl, { zone: ZONE, position: Math.max(0, Math.round(seconds)) }); }
  setShuffle(mode: 'off' | 'all' | 'toggle') { return this.control({ mode_shuffle: mode }); }
  setRepeat(mode: 'off' | 'all' | 'one' | 'toggle') { return this.control({ mode_repeat: mode }); }

  recallPreset(id: number) { return this.request(PATHS.recallPreset, { zone: ZONE, preset: id }); }
  playRadioUrl(name: string, url: string) { return this.request(PATHS.radio, { zone: ZONE, name, url }); }

  /**
   * Change an input's settings: show/hide (`ui_selectable`), `name` (nameable inputs only;
   * an empty name is rejected, so send default_name to reset), `tv_optimised` ('on'|'off'),
   * `normalisation`, `power_control`. Verified on the CXN100 SE.
   */
  setSourceSettings(sourceId: string, fields: { ui_selectable?: boolean; name?: string; tv_optimised?: string; normalisation?: string; power_control?: string }) {
    const params: Params = { source_id: sourceId };
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) params[k] = v;
    return this.request(PATHS.sources, params);
  }

  /** Current Wi-Fi link (`current` of /system/network/wireless): 0-100 signal, frequency, BSSID. Read-only; never scans. */
  /** UPnP devices the streamer hosts (its media player on port 8050), with description URLs. */
  async getUpnpDevices(): Promise<UpnpDeviceInfo[]> {
    const data = await this.request<{ devices?: UpnpDeviceInfo[] }>(PATHS.upnp);
    return data?.devices ?? [];
  }

  /** Streaming services built into the streamer (qobuz, tidal, amazon, deezer). */
  async getServices(): Promise<StreamingService[]> {
    const data = await this.request<{ services?: StreamingService[] }>(PATHS.services);
    return data?.services ?? [];
  }

  async getWirelessLink(): Promise<WirelessLink | undefined> {
    const data = await this.request<{ current?: WirelessLink }>(PATHS.wireless);
    return data?.current;
  }

  setDisplayBrightness(b: DisplayBrightness) { return this.request(PATHS.display, { brightness: b }); }
  setDeviceName(name: string) { return this.request(PATHS.info, { name }); }
  setAudioOutput(id: string) { return this.request(PATHS.audioOutput, { zone: ZONE, id }); }

  setEqEnabled(enabled: boolean) { return this.request(PATHS.audio, { zone: ZONE, user_eq: enabled }); }
  setEqBands(bands: EQBand[]) { return this.request(PATHS.audio, { zone: ZONE, user_eq_bands: eqBandsToParam(bands) }); }
  setEqPreset(name: keyof typeof EQ_PRESETS | string) {
    const gains = EQ_PRESETS[name];
    if (!gains) throw new SmoipError(`Unknown EQ preset ${name}`);
    return this.setEqBands(gains.map((gain, index) => ({ index, gain })));
  }
  setBalance(balance: number) { return this.request(PATHS.audio, { zone: ZONE, balance: Math.max(-15, Math.min(15, Math.round(balance))) }); }
  setRoomCorrection(enabled: boolean) { return this.request(PATHS.audio, { zone: ZONE, tilt_eq: enabled }); }
  setRoomCorrectionIntensity(v: number) { return this.request(PATHS.audio, { zone: ZONE, tilt_intensity: Math.max(-15, Math.min(15, Math.round(v))) }); }
  setVolumeLimit(percent: number) { return this.request(PATHS.audio, { volume_limit_percent: Math.max(1, Math.min(100, Math.round(percent))) }); }
}
