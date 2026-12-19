import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DeviceState, StreamMagicClient } from '@streamsorcerer/smoip-client';
import {
  Player, SearchEngine, SearchLibrary, normalizeSettings, type SearchProgress, type SearchSettings, type SearchResult,
} from '@streamsorcerer/search';
import { makeSearchNet } from './searchNet';

const SETTINGS_KEY = 'streamsorcerer.search';
const RECENT_KEY = 'streamsorcerer.search.recent';

function loadSettings(): SearchSettings {
  try { return normalizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') ?? undefined); } catch { return normalizeSettings(undefined); }
}

/** Everything global search needs, shared by the search box, results page and Settings. */
export function useSearch(client: StreamMagicClient | null, state: DeviceState) {
  const [settings, setSettingsState] = useState<SearchSettings>(loadSettings);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const presetsRef = useRef(state.presets?.presets ?? []);
  presetsRef.current = state.presets?.presets ?? [];
  const [streamerUpnp, setStreamerUpnp] = useState<string | undefined>();
  const upnpRef = useRef(streamerUpnp);
  upnpRef.current = streamerUpnp;

  const net = useMemo(makeSearchNet, []);
  const library = useMemo(() => new SearchLibrary({
    net,
    getSettings: () => settingsRef.current,
    getStreamerDescriptionUrl: () => upnpRef.current,
    getPresets: () => presetsRef.current,
  }), [net]);

  // The streamer's own UPnP player: plays local results, and lists a USB drive if one is in.
  const connected = !!state.info;
  useEffect(() => {
    if (!client || !connected) return;
    let alive = true;
    client.getUpnpDevices().then((d) => { if (alive) setStreamerUpnp(d[0]?.description_url); }, () => {});
    return () => { alive = false; };
  }, [client, connected]);

  const player = useMemo(() => client && new Player({
    net,
    streamer: { playRadioUrl: (n, u) => client.playRadioUrl(n, u), recallPreset: (id) => client.recallPreset(id) },
    getStreamerDescriptionUrl: () => upnpRef.current,
    contentDirectory: (udn) => library.contentDirectory(udn),
    relocate: (tracks) => library.relocate(tracks),
  }), [client, net, library]);
  useEffect(() => () => player?.dispose(), [player]);

  const engine = useMemo(() => {
    let providers: Awaited<ReturnType<SearchLibrary['providers']>> = [];
    let ready: Promise<void> | undefined;
    const e = new SearchEngine(() => providers);
    return {
      /** Resolve providers (loads server descriptions) before the first search after a change. */
      prepare() { return (ready ??= library.providers().then((p) => { providers = p; })); },
      invalidate() { ready = undefined; },
      engine: e,
    };
  }, [library]);
  useEffect(() => { engine.invalidate(); }, [engine, settings, streamerUpnp]);

  const setSettings = useCallback((s: SearchSettings) => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    setSettingsState(s);
  }, []);

  /** Start a search; returns a cancel function. */
  const run = useCallback((q: string, limit: number, onUpdate: (p: SearchProgress) => void, kinds?: SearchResult['kind'][]) => {
    let cancel: (() => void) | undefined;
    let cancelled = false;
    engine.prepare().then(() => { if (!cancelled) cancel = engine.engine.run(q, { limit, kinds, onUpdate }); });
    return () => { cancelled = true; cancel?.(); };
  }, [engine]);

  const [recent, setRecent] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); } catch { return []; } });
  const remember = useCallback((q: string) => {
    const t = q.trim();
    if (!t) return;
    setRecent((r) => {
      const next = [t, ...r.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 8);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  return { settings, setSettings, library, player, run, recent, remember, streamerUpnp };
}

export type SearchApi = ReturnType<typeof useSearch>;
