import { WebSocketTransport, type Transport, type TransportHandlers } from '@streamsorcerer/smoip-client';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Desktop: the Rust side opens the socket straight to the device (no CORS / mixed-content limits). */
class TauriTransport implements Transport {
  private ws?: import('@tauri-apps/plugin-websocket').default;
  private unlisten?: () => void;
  constructor(private host: string) {}

  async connect(h: TransportHandlers) {
    const { default: WS } = await import('@tauri-apps/plugin-websocket');
    const ws = await WS.connect(`ws://${this.host}/smoip`, { headers: { Origin: `ws://${this.host}` } });
    this.ws = ws;
    this.unlisten = ws.addListener((m) => {
      if (m.type === 'Text') h.onMessage(m.data);
      else if (m.type === 'Close') { this.cleanup(); h.onClose(m.data?.reason); }
    });
  }
  async send(text: string) {
    if (!this.ws) throw new Error('Not connected');
    await this.ws.send(text);
  }
  async close() {
    const ws = this.ws;
    this.cleanup();
    await ws?.disconnect().catch(() => {});
  }
  private cleanup() { this.unlisten?.(); this.unlisten = undefined; this.ws = undefined; }
}

/** Browser: talk to the relay on the same origin, which forwards to the device. */
function relayUrl(host: string) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/smoip?host=${encodeURIComponent(host)}`;
}

export function makeTransport(host: string): Transport {
  return isTauri ? new TauriTransport(host) : new WebSocketTransport(relayUrl(host));
}

export interface FoundStreamer { host: string; name: string; model: string }

/** Look for streamers on the LAN: natively in the desktop app, via the relay in a browser. */
export async function discoverStreamers(): Promise<FoundStreamer[]> {
  if (isTauri) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<FoundStreamer[]>('discover_streamers', { timeoutMs: 3000 });
  }
  const r = await fetch('/api/discover');
  if (!r.ok) throw new Error(`Discovery failed (${r.status})`);
  return r.json();
}

/** Browser only: a relay started with SMD_DEVICE pins one streamer. */
export async function pinnedDevice(): Promise<string | null> {
  if (isTauri) return null;
  try { return (await (await fetch('/config.json')).json()).device ?? null; } catch { return null; }
}
