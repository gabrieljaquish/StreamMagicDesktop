import type { Net } from '@streamsorcerer/search';
import { isTauri } from './transport';

/**
 * Network access for global search. The desktop app goes through Rust (tauri-plugin-http and
 * an SSDP command), which isn't bound by the webview's CORS rules. The web app goes through
 * the relay, which only forwards to LAN hosts and the radio directory.
 */
export function makeSearchNet(): Net {
  if (isTauri) {
    return {
      async fetchText(url, init = {}) {
        const { fetch } = await import('@tauri-apps/plugin-http');
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 10000);
        init.signal?.addEventListener('abort', () => ctrl.abort());
        try {
          const r = await fetch(url, { method: init.method ?? 'GET', headers: init.headers, body: init.body, signal: ctrl.signal });
          return { status: r.status, text: await r.text() };
        } finally { clearTimeout(t); }
      },
      async discoverMediaServers(o = {}) {
        const { invoke } = await import('@tauri-apps/api/core');
        return invoke<string[]>('discover_media_servers', { host: o.host ?? null, timeoutMs: o.timeoutMs ?? 3000 });
      },
    };
  }
  return {
    async fetchText(url, init = {}) {
      const r = await fetch('/api/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, method: init.method, headers: init.headers, body: init.body, timeoutMs: init.timeoutMs }),
        signal: init.signal,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Relay answered ${r.status}`);
      return j as { status: number; text: string };
    },
    async discoverMediaServers(o = {}) {
      const r = await fetch(`/api/media-servers${o.host ? `?host=${encodeURIComponent(o.host)}` : ''}`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Relay answered ${r.status}`);
      return j as string[];
    },
  };
}
