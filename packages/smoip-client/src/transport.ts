/**
 * A transport carries SMOIP JSON text frames to and from the device.
 * The browser build uses a plain WebSocket (to the relay); the Tauri build
 * uses the native websocket plugin so it can talk to the device directly.
 */
export interface TransportHandlers {
  onMessage(text: string): void;
  onClose(reason?: string): void;
}

export interface Transport {
  connect(handlers: TransportHandlers): Promise<void>;
  send(text: string): Promise<void>;
  close(): Promise<void>;
}

/** Minimal shape of the WHATWG WebSocket, so this works in browsers and with `ws` in Node. */
interface WebSocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: { reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
}
type WebSocketCtor = new (url: string) => WebSocketLike;

/** Plain WebSocket transport. `url` is ws://device/smoip, or the relay's /smoip?host=... */
export class WebSocketTransport implements Transport {
  private ws?: WebSocketLike;
  constructor(private url: string, private Ctor: WebSocketCtor = (globalThis as any).WebSocket) {
    if (!this.Ctor) throw new Error('No WebSocket implementation available');
  }

  connect(h: TransportHandlers): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new this.Ctor(this.url);
      this.ws = ws;
      let opened = false;
      ws.onopen = () => { opened = true; resolve(); };
      ws.onerror = () => { if (!opened) reject(new Error(`Could not connect to ${this.url}`)); };
      ws.onclose = (ev) => { if (opened) h.onClose(ev?.reason); else reject(new Error(`Connection to ${this.url} closed`)); };
      ws.onmessage = (ev) => h.onMessage(typeof ev.data === 'string' ? ev.data : String(ev.data));
    });
  }

  async send(text: string): Promise<void> {
    if (!this.ws || this.ws.readyState !== 1) throw new Error('Not connected');
    this.ws.send(text);
  }

  async close(): Promise<void> {
    const ws = this.ws;
    this.ws = undefined;
    if (ws) { ws.onclose = null; ws.close(); }
  }
}
