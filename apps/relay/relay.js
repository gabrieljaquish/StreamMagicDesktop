// StreamMagic relay: serves the built UI and forwards /smoip WebSockets to the device.
// Browsers can't talk to the streamer directly (no CORS, ws:// from https, Origin checks),
// so the page talks to this relay on its own origin and the relay talks to the device.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { WebSocketServer, WebSocket } from 'ws';
import { discover as defaultDiscover } from './discover.js';
import { handleSearchApi } from './search.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };

/** Only relay to hosts on the local network, so this can't be used as an open proxy. */
export function isAllowedHost(hostPort, extra = []) {
  const host = hostPort.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (extra.includes(host) || extra.includes(hostPort)) return true;
  if (host === 'localhost' || host.endsWith('.local')) return true;
  if (net.isIPv4(host)) {
    const [a, b] = host.split('.').map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (net.isIPv6(host)) return host === '::1' || /^f[cd]/i.test(host) || /^fe80/i.test(host);
  return false;
}

export function createRelay({ staticDir, device, allowedHosts = [], log = console.log, discover = defaultDiscover, searchApi = {} } = {}) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/healthz') { res.writeHead(200).end('ok'); return; }
    if (u.pathname === '/api/discover') {
      discover().then(
        (found) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(found)),
        (e) => res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: String(e) })),
      );
      return;
    }
    if (handleSearchApi(req, res, { allowedHosts, ...searchApi })) return;
    if (u.pathname === '/config.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ device: device ?? null }));
      return;
    }
    if (!staticDir) { res.writeHead(404).end(); return; }
    let file = path.normalize(path.join(staticDir, decodeURIComponent(u.pathname)));
    if (!file.startsWith(path.resolve(staticDir))) { res.writeHead(403).end(); return; }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(staticDir, 'index.html');
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' }).end(buf);
    });
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname !== '/smoip') { socket.destroy(); return; }
    const target = device ?? u.searchParams.get('host') ?? '';
    if (!target || !isAllowedHost(target, allowedHosts)) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      log(`refused relay to "${target}"`);
      return;
    }
    wss.handleUpgrade(req, socket, head, (client) => bridge(client, target));
  });

  function bridge(client, target) {
    const upstream = new WebSocket(`ws://${target}/smoip`, { headers: { Origin: `ws://${target}` }, handshakeTimeout: 5000 });
    const queue = [];
    upstream.on('open', () => { for (const m of queue.splice(0)) upstream.send(m); });
    upstream.on('message', (data) => { if (client.readyState === 1) client.send(String(data)); });
    upstream.on('close', () => client.close(1001, 'device closed'));
    upstream.on('error', (e) => { log(`device ${target}: ${e.message}`); client.close(1011, 'device unreachable'); });
    client.on('message', (data) => {
      const m = String(data);
      if (upstream.readyState === 1) upstream.send(m); else if (upstream.readyState === 0) queue.push(m);
    });
    client.on('close', () => upstream.close());
    client.on('error', () => upstream.close());
  }

  return {
    server,
    listen: (port = 8787, host = '127.0.0.1') => new Promise((r) => server.listen(port, host, () => r(server.address().port))),
    close: () => new Promise((r) => { for (const c of wss.clients) c.terminate(); server.close(() => r()); }),
  };
}
