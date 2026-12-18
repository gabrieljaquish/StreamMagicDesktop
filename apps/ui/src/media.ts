import { useEffect, useRef } from 'react';
import { resolveArtUrl, type DeviceState, type StreamMagicClient } from '@streamsorcerer/smoip-client';
import { isTauri } from './transport';

/**
 * Publishes the streamer's track to the OS "Now Playing" (macOS Control Center, Windows media
 * overlay, Linux MPRIS) and handles the keyboard media keys. Desktop app only; the Rust side
 * is apps/desktop/src-tauri/src/media.rs.
 */
export function useSystemMedia(client: StreamMagicClient | null, state: DeviceState, host: string | null) {
  const clientRef = useRef(client);
  clientRef.current = client;
  const last = useRef('');

  // Media keys -> streamer
  useEffect(() => {
    if (!isTauri) return;
    let unlisten: (() => void) | undefined;
    import('@tauri-apps/api/event').then(({ listen }) =>
      listen<string>('media-control', ({ payload }) => {
        const c = clientRef.current;
        if (!c) return;
        const [cmd, arg] = payload.split(':');
        const p =
          cmd === 'toggle' ? c.togglePlay()
          : cmd === 'play' ? c.play()
          : cmd === 'pause' ? c.pause()
          : cmd === 'stop' ? c.stop()
          : cmd === 'next' ? c.next()
          : cmd === 'previous' ? c.previous()
          : cmd === 'seek' ? c.seek(Number(arg))
          : cmd === 'volume' ? c.setVolume(Number(arg))
          : undefined;
        p?.catch(() => {});
      }).then((u) => { unlisten = u; }),
    );
    return () => unlisten?.();
  }, []);

  // Streamer -> OS now playing (only on meaningful changes; position is re-sent on state change)
  useEffect(() => {
    if (!isTauri || !client) return;
    const np = state.nowPlaying;
    const md = state.playState?.metadata ?? {};
    const idle = client.inStandby || np?.state === 'PROMPT' || np?.state === 'NO_SIGNAL';
    const playing = !idle && state.playState?.state === 'play';
    const now = {
      title: idle ? undefined : md.title ?? np?.display?.line1 ?? md.name,
      artist: idle ? undefined : md.artist ?? np?.display?.line2 ?? md.station,
      album: idle ? undefined : md.album ?? np?.display?.line3,
      artUrl: idle || !host ? undefined : resolveArtUrl(host, md.art_url ?? np?.display?.art_url),
      duration: idle ? undefined : md.duration ?? np?.display?.progress?.duration,
      state: idle ? 'stopped' : playing ? 'playing' : 'paused',
    };
    const key = JSON.stringify(now);
    if (key === last.current) return;
    last.current = key;
    import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke('media_update', { now: { ...now, position: client.livePosition() } }))
      .catch(() => {});
  });
}
