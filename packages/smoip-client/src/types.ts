/** Types for the StreamMagic SMOIP API. Mirrors openapi/streammagic.yaml. */

export type Zone = 'ZONE1';

export interface Envelope<T = unknown> {
  path: string;
  type?: 'response' | 'update' | string;
  result?: number;
  message?: string;
  params?: { data?: T; code?: number; message?: string; [k: string]: unknown };
}

export interface Info {
  name: string;
  model: string;
  timezone?: string;
  locale?: string;
  udn?: string;
  unit_id?: string;
  api?: string;
  versions?: { component: string; version: string }[];
  [k: string]: unknown;
}

export interface Source {
  id: string;
  name: string;
  default_name?: string;
  nameable?: boolean;
  ui_selectable?: boolean;
  description?: string;
  description_locale?: string;
  preferred_order?: number;
  class?: string;
  ui_screen?: string;
  tv_optimised?: string;
  normalisation?: string;
  power_control?: string;
  [k: string]: unknown;
}

export type ControlBusMode = 'amplifier' | 'receiver' | 'off';
export type StandbyMode = 'ECO_MODE' | 'NETWORK';
export type DisplayBrightness = 'bright' | 'dim' | 'off';

export interface ZoneState {
  /** Source id, or 'IDLE' when the unit is in standby. */
  source: string;
  power: boolean;
  pre_amp_mode?: boolean;
  /** The CXN100 SE reports a string ('on'); older docs say boolean. */
  pre_amp_state?: boolean | string;
  volume_step?: number;
  volume_db?: number;
  volume_percent?: number;
  mute?: boolean;
  audio_output?: string;
  cbus?: ControlBusMode;
  standby_mode?: StandbyMode;
  auto_power_down?: number;
}

export interface TrackMetadata {
  class?: string;
  source?: string;
  name?: string;
  title?: string;
  artist?: string;
  album?: string;
  station?: string;
  art_url?: string;
  duration?: number;
  codec?: string;
  encoding?: string;
  sample_format?: string;
  sample_rate?: number;
  bitrate?: number;
  lossless?: boolean;
  mqa?: string;
  signal?: boolean;
  radio_id?: number;
}

export interface PlayState {
  state: string;
  presettable?: boolean;
  position?: number;
  mode_repeat?: string;
  mode_shuffle?: string;
  metadata?: TrackMetadata;
}

export type TransportControl =
  | 'pause' | 'play' | 'play_pause' | 'toggle_shuffle' | 'toggle_repeat'
  | 'track_next' | 'track_previous' | 'seek' | 'stop';

export interface NowPlaying {
  /** e.g. 'PROMPT' when idle. */
  state?: string;
  source?: { id: string; name: string };
  allow_apd?: boolean;
  listening_on?: string;
  /** Present when state is 'PROMPT'. Names seen: STANDBY, SPOTIFY_READY_TO_PLAY, QOBUZ_SELECT_DEVICE. */
  prompt?: { name: string; text: string; text_locale?: string };
  /** Present when state is 'NO_SIGNAL' on a digital input. */
  /** Front-panel text. While playing: line1-3 = title/artist/album, format = quality (e.g. "Lossless"), progress. */
  display?: {
    line1?: string; line2?: string; line3?: string; format?: string; mqa?: string;
    playback_source?: string; class?: string; art_url?: string;
    progress?: { position?: number; duration?: number };
  };
  queue?: { shuffle?: string; repeat?: string };
  controls?: TransportControl[];
}

export interface Output { id: string; name: string }
export interface AudioOutput { outputs?: Output[] }
export interface Display { brightness: DisplayBrightness }
export interface PowerSettings { power?: string; standby_mode?: StandbyMode; auto_power_down?: number }
export interface NetworkState { state?: string; type?: string; name?: string; ipv4?: string; ipv6?: string; internet?: boolean; signal_bars?: number }
export interface SleepTimer { active: boolean; duration: number; remaining: number; volume_ramp?: number; update_interval?: number }
export interface Update { early_update?: boolean; update_available?: boolean; updating?: boolean }

export interface Preset {
  id: number;
  name: string;
  type?: string;
  class?: string;
  state?: string;
  is_playing?: boolean;
  art_url?: string;
  airable_radio_id?: number;
}

export interface PresetList {
  start?: number;
  end?: number;
  max_presets?: number;
  presettable?: boolean;
  presets?: Preset[];
}

export type EQFilter =
  | 'PASSTHROUGH' | 'PEAKING' | 'LOWSHELF' | 'HIGHSHELF' | 'NOTCH' | 'HIGHPASS' | 'LOWPASS' | 'ALLPASS';

export interface EQBand { index: number; filter?: EQFilter; freq?: number; gain?: number; q?: number }

export interface Audio {
  digital_outputs?: boolean;
  digital_filter?: string;
  phase_invert?: boolean;
  volume_limit_percent?: number;
  balance?: number;
  pipeline?: 'DSP' | 'DIRECT';
  tilt_eq?: { enabled: boolean; intensity: number };
  user_eq?: { enabled: boolean; bands?: EQBand[] };
}

/** Everything the client keeps in sync with the device. */
export interface DeviceState {
  info?: Info;
  sources: Source[];
  zone?: ZoneState;
  playState?: PlayState;
  /** Local time (ms) when playState.position was last reported. */
  positionUpdatedAt?: number;
  nowPlaying?: NowPlaying;
  nowPlayingUpdatedAt?: number;
  audio?: Audio;
  audioOutput?: AudioOutput;
  display?: Display;
  update?: Update;
  presets?: PresetList;
  power?: PowerSettings;
  network?: NetworkState;
  sleepTimer?: SleepTimer;
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

/** EQ presets as shipped in the StreamMagic app (7 band gains, dB). */
export const EQ_PRESETS: Record<string, number[]> = {
  flat: [0, 0, 0, 0, 0, 0, 0],
  bass_boost: [3, 3, 1, 0, -1, -0.5, -0.3],
  bass_reduction: [-4.6, -1.8, -0.6, 0, 0.6, 0.4, 0],
  voice_clarity: [-6, -3.4, 3, 3, 3, 2.2, -1.4],
  treble_boost: [0, 0, 0, 0, 0.6, 1.8, 3],
  treble_reduction: [0, 0, 0, 0, 0, -1.2, -4.2],
  tv: [-1.9, -0.8, 1, 1, 0.8, 0, -0.8],
  movie: [0, 1.4, -0.4, -2, -0.6, 0.6, 1.1],
  gaming: [3, 3, 1, -1, -1, 0.6, -0.2],
};

/** GET /system/upnp: UPnP devices hosted by the streamer. */
export interface UpnpDeviceInfo { model?: string; name?: string; manufacturer?: string; udn?: string; description_url: string }

/** GET /system/services: built-in streaming services. */
export interface StreamingService { service_id: string; supported: boolean; app_visible?: boolean; version?: number }
