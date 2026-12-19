// Play a search result on the streamer.
//  * Radio: SMOIP /stream/radio with the stream URL, or recall the preset.
//  * Songs, albums and playlists from a media server or the USB drive: the streamer's own
//    UPnP renderer (AVTransport on port 8050). Albums play as a queue we keep ourselves:
//    the next track is handed over with SetNextAVTransportURI, so playback is gapless and
//    keeps going if the app is closed mid-track (it stops after that track).
import { AVTransport, AVT, ContentDirectory, didlWrap, findService, kindOf, loadDevice, type DidlObject } from './upnp.js';
import type { Net, SearchResult } from './types.js';

export interface StreamerControls {
  playRadioUrl(name: string, url: string): Promise<unknown>;
  recallPreset(id: number): Promise<unknown>;
}

export interface PlayerOptions {
  net: Net;
  streamer: StreamerControls;
  getStreamerDescriptionUrl(): string | undefined;
  contentDirectory(serverUdn: string): Promise<ContentDirectory | undefined>;
  /** Find tracks again when the renderer rejects their URLs (the server re-numbered its files). */
  relocate?(tracks: QueueTrack[]): Promise<QueueTrack[] | undefined>;
  pollMs?: number;
}

export interface QueueTrack { url: string; didl: string; title: string }

export class Player {
  private avt?: { url: string; t: Promise<AVTransport> };
  private queue: QueueTrack[] = [];
  private index = 0;
  private poll?: ReturnType<typeof setInterval>;
  private listeners = new Set<(q: { tracks: QueueTrack[]; index: number }) => void>();

  constructor(private o: PlayerOptions) {}

  onQueue(fn: (q: { tracks: QueueTrack[]; index: number }) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit() { for (const l of this.listeners) l({ tracks: this.queue, index: this.index }); }

  /** Whether this result can be played (artists open a results page instead). */
  static canPlay(r: SearchResult) { return r.play.type !== 'none'; }

  async play(r: SearchResult): Promise<void> {
    const p = r.play;
    switch (p.type) {
      case 'radio-url': this.clearQueue(); await this.o.streamer.playRadioUrl(p.name, p.url); return;
      case 'preset': this.clearQueue(); await this.o.streamer.recallPreset(p.preset); return;
      case 'upnp-item': await this.playTracks([{ url: p.url, didl: p.didl, title: r.title }], 0); return;
      case 'upnp-tracks':
        if (!p.tracks.length) throw new Error(`Nothing playable in “${r.title}”`);
        await this.playTracks(p.tracks, 0);
        return;
      case 'upnp-container': {
        const cd = await this.o.contentDirectory(p.serverId);
        if (!cd) throw new Error('That media server is no longer available');
        const tracks = await this.containerTracks(cd, p.containerId);
        if (!tracks.length) throw new Error(`Nothing playable in “${r.title}”`);
        await this.playTracks(tracks, 0);
        return;
      }
      default: throw new Error('This result can’t be played directly');
    }
  }

  /**
   * Play a list of songs as a queue, starting at `start`: clicking a track in a folder or an
   * album plays it and carries on with the ones after it.
   */
  async playList(results: SearchResult[], start = 0) {
    const tracks: QueueTrack[] = [];
    let at = 0;
    results.forEach((r, i) => {
      if (i === start) at = tracks.length;
      if (r.play.type === 'upnp-item') tracks.push({ url: r.play.url, didl: r.play.didl, title: r.title });
    });
    if (!tracks.length) throw new Error('Nothing playable here');
    await this.playTracks(tracks, Math.min(at, tracks.length - 1));
  }

  private async containerTracks(cd: ContentDirectory, id: string): Promise<QueueTrack[]> {
    const kids = await cd.browseAll(id, 1000);
    const songs = kids.filter((k: DidlObject) => !k.container && kindOf(k.cls) === 'song' && k.res?.url);
    // Albums: by track number when the server gives one; playlists keep their own order.
    if (songs.every((s) => s.trackNumber) && songs.some((s) => s.parentId === id)) songs.sort((a, b) => a.trackNumber! - b.trackNumber!);
    return songs.map((s) => ({ url: s.res!.url, didl: didlWrap(s.xml), title: s.title }));
  }

  private transport(): Promise<AVTransport> {
    const url = this.o.getStreamerDescriptionUrl();
    if (!url) return Promise.reject(new Error('The streamer’s media player isn’t available'));
    if (this.avt?.url !== url) {
      const t = loadDevice(this.o.net, url).then((d) => {
        const svc = findService(d, AVT);
        if (!svc) throw new Error('The streamer has no UPnP player');
        return new AVTransport(this.o.net, svc);
      });
      t.catch(() => { if (this.avt?.t === t) this.avt = undefined; });
      this.avt = { url, t };
    }
    return this.avt.t;
  }

  async playTracks(tracks: QueueTrack[], start: number, retried = false): Promise<void> {
    const avt = await this.transport();
    this.clearQueue();
    const first = tracks[start];
    try {
      await avt.setUri(first.url, first.didl.startsWith('<DIDL') ? first.didl : didlWrap(first.didl));
    } catch (e) {
      // "Invalid args" / "resource not found": the file moved (drive replugged, streamer restarted).
      if (retried || !this.o.relocate || !/invalid arg|not found|\b(402|714|716)\b/i.test(String((e as Error)?.message ?? e))) throw e;
      const moved = await this.o.relocate(tracks);
      const at = moved?.findIndex((t) => t.title === first.title) ?? -1;
      if (!moved?.length || at < 0) throw new Error(`“${first.title}” is no longer on that drive or server`);
      return this.playTracks(moved, at, true);
    }
    await avt.play();
    this.queue = tracks.map((t) => ({ ...t, didl: t.didl.startsWith('<DIDL') ? t.didl : didlWrap(t.didl) }));
    this.index = start;
    this.emit();
    if (tracks.length > start + 1) {
      await avt.setNextUri(this.queue[start + 1].url, this.queue[start + 1].didl).catch(() => {});
      this.poll = setInterval(() => this.follow(avt).catch(() => {}), this.o.pollMs ?? 3000);
    }
  }

  /** Watch the renderer; when it moves to the next track, queue the one after. */
  private async follow(avt: AVTransport) {
    const { trackUri } = await avt.positionInfo();
    if (!trackUri || trackUri === this.queue[this.index]?.url) return;
    const at = this.queue.findIndex((t, i) => i > this.index && t.url === trackUri);
    if (at < 0) { this.clearQueue(); return; } // something else is playing now
    this.index = at;
    this.emit();
    const next = this.queue[at + 1];
    if (next) await avt.setNextUri(next.url, next.didl);
    else this.clearQueue(false);
  }

  clearQueue(notify = true) {
    if (this.poll) clearInterval(this.poll);
    this.poll = undefined;
    if (notify && this.queue.length) { this.queue = []; this.index = 0; this.emit(); }
  }

  dispose() { this.clearQueue(); this.listeners.clear(); }
}
