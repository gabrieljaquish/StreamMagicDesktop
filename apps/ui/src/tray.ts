import { useEffect, useRef } from 'react';
import type { DeviceState, StreamMagicClient } from '@streamsorcerer/smoip-client';
import { formatQuality } from '@streamsorcerer/smoip-client';
import { isTauri } from './transport';
import trayIconUrl from './tray-icon.png?url';

type Tray = import('@tauri-apps/api/tray').TrayIcon;

export const TRAY_TITLE_KEY = 'streamsorcerer.trayTitle';
const MAX_TITLE = 32;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** What the menu shows, reduced to the fields that matter so we only rebuild on real changes. */
function snapshot(state: DeviceState, standby: boolean) {
  const np = state.nowPlaying;
  const md = state.playState?.metadata ?? {};
  const idle = standby || np?.state === 'PROMPT' || np?.state === 'NO_SIGNAL';
  const source = state.sources.find((s) => s.id === state.zone?.source)?.name ?? np?.source?.name ?? '';
  return {
    device: state.info?.name ?? 'StreamSorcerer',
    standby,
    idle,
    title: idle ? (standby ? 'Standby' : np?.prompt?.text ?? np?.display?.format ?? source) : md.title ?? md.name ?? source,
    artist: idle ? '' : [md.artist, md.album ?? md.station].filter(Boolean).join(' — '),
    quality: idle ? '' : formatQuality(md) ?? '',
    source,
    playing: !idle && state.playState?.state === 'play',
    controls: state.nowPlaying?.controls ?? null,
    volume: state.zone?.pre_amp_mode ? state.zone?.volume_percent : undefined,
    mute: !!state.zone?.mute,
  };
}

/**
 * macOS menu bar (and Windows tray) mini player. Shows the current track next to the icon
 * and offers transport, volume and power controls. Only runs inside the desktop app.
 */
export function useTray(client: StreamMagicClient | null, state: DeviceState, connected: boolean) {
  const trayRef = useRef<Tray | null>(null);
  const lastKey = useRef('');
  const clientRef = useRef(client);
  clientRef.current = client;

  // Create once.
  useEffect(() => {
    if (!isTauri) return;
    let disposed = false;
    (async () => {
      const [{ TrayIcon }, { Image }] = await Promise.all([import('@tauri-apps/api/tray'), import('@tauri-apps/api/image')]);
      const bytes = new Uint8Array(await (await fetch(trayIconUrl)).arrayBuffer());
      const tray = await TrayIcon.new({ id: 'streamsorcerer-player', tooltip: 'StreamSorcerer', showMenuOnLeftClick: true });
      await tray.setIconTemplated(await Image.fromBytes(bytes));
      if (disposed) { await tray.close(); return; }
      trayRef.current = tray;
      lastKey.current = '';
    })().catch((e) => console.error('tray', e));
    return () => {
      disposed = true;
      trayRef.current?.close();
      trayRef.current = null;
    };
  }, []);

  // Update on changes.
  useEffect(() => {
    const tray = trayRef.current;
    if (!isTauri || !tray || !client) return;
    const snap = snapshot(state, client.inStandby);
    const showTitle = localStorage.getItem(TRAY_TITLE_KEY) !== 'off';
    const key = JSON.stringify([snap, connected, showTitle]);
    if (key === lastKey.current) return;
    lastKey.current = key;
    void rebuild(tray, snap, connected, showTitle).catch((e) => console.error('tray', e));
  });

  async function rebuild(tray: Tray, s: ReturnType<typeof snapshot>, connected: boolean, showTitle: boolean) {
    const { Menu, MenuItem, PredefinedMenuItem } = await import('@tauri-apps/api/menu');
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const c = () => clientRef.current;
    const act = (fn: (cl: StreamMagicClient) => Promise<unknown>) => () => { const cl = c(); if (cl) fn(cl).catch(() => {}); };
    const can = (name: string) => !s.controls || s.controls.includes(name as never);
    const sep = () => PredefinedMenuItem.new({ item: 'Separator' });
    const info = (text: string) => MenuItem.new({ text, enabled: false });

    const items = [];
    if (!connected) {
      items.push(await info(`${s.device}: not connected`));
    } else {
      items.push(await info(clip(s.title || 'Nothing playing', 60)));
      if (s.artist) items.push(await info(clip(s.artist, 60)));
      const meta = [s.source, s.quality].filter(Boolean).join(' · ');
      if (meta) items.push(await info(clip(meta, 60)));
      items.push(await sep());
      if (!s.standby) {
        items.push(await MenuItem.new({ text: s.playing ? 'Pause' : 'Play', enabled: can('play_pause') || can('play') || can('pause'), action: act((cl) => cl.togglePlay()) }));
        items.push(await MenuItem.new({ text: 'Next Track', enabled: can('track_next'), action: act((cl) => cl.next()) }));
        items.push(await MenuItem.new({ text: 'Previous Track', enabled: can('track_previous'), action: act((cl) => cl.previous()) }));
        items.push(await sep());
        if (s.volume !== undefined) {
          items.push(await info(`Volume ${s.volume}%${s.mute ? ' (muted)' : ''}`));
          items.push(await MenuItem.new({ text: 'Volume Up', action: act((cl) => cl.setVolume((cl.state.zone?.volume_percent ?? 0) + 5)) }));
          items.push(await MenuItem.new({ text: 'Volume Down', action: act((cl) => cl.setVolume((cl.state.zone?.volume_percent ?? 0) - 5)) }));
        } else {
          items.push(await MenuItem.new({ text: 'Volume Up', action: act((cl) => cl.volumeStep(1)) }));
          items.push(await MenuItem.new({ text: 'Volume Down', action: act((cl) => cl.volumeStep(-1)) }));
        }
        items.push(await MenuItem.new({ text: s.mute ? 'Unmute' : 'Mute', action: act((cl) => cl.setMute(!cl.state.zone?.mute)) }));
        items.push(await sep());
      }
      items.push(await MenuItem.new({ text: s.standby ? 'Turn On' : 'Standby', action: act((cl) => (cl.inStandby ? cl.powerOn() : cl.standby())) }));
    }
    items.push(await MenuItem.new({
      text: 'Show StreamSorcerer',
      action: () => { const w = getCurrentWindow(); void w.unminimize().then(() => w.show()).then(() => w.setFocus()); },
    }));
    items.push(await sep());
    items.push(await PredefinedMenuItem.new({ item: 'Quit', text: 'Quit StreamMagic' }));

    await tray.setMenu(await Menu.new({ items }));
    const title = connected && showTitle && !s.standby && s.title
      ? `${s.playing ? '▶ ' : ''}${clip([s.title, s.artist.split(' — ')[0]].filter(Boolean).join(' – '), MAX_TITLE)}`
      : null;
    await tray.setTitle(title);
    await tray.setTooltip([s.title, s.artist].filter(Boolean).join('\n') || 'StreamSorcerer');
  }
}
