// Global search support for the web app. A browser page can't send SOAP to LAN devices,
// can't do SSDP multicast and is blocked by CORS on most APIs, so the page asks the relay:
//   POST /api/fetch          {url, method, headers, body} -> {status, text}
//   GET  /api/media-servers  [?host=10.0.20.5]            -> [descriptionUrl, ...]
// /api/fetch only reaches LAN hosts over http and the radio-browser.info directory, so the
// relay can't be used as an open proxy.
import http from 'node:http';
import https from 'node:https';
import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import net from 'node:net';
import { isAllowedHost } from './relay.js';

const MAX_BODY = 4 * 1024 * 1024;
const RADIO_HOST = /^[a-z0-9-]+\.api\.radio-browser\.info$/i;

export function isAllowedFetch(urlStr, extra = []) {
  let u;
  try { u = new URL(urlStr); } catch { return false; }
  if (u.username || u.password) return false;
  if (u.protocol === 'https:') return RADIO_HOST.test(u.hostname) && (!u.port || u.port === '443');
  if (u.protocol === 'http:') return isAllowedHost(u.host, extra);
  return false;
}

export function proxyFetch({ url, method = 'GET', headers = {}, body, timeoutMs = 10000 }) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    const safeHeaders = Object.fromEntries(Object.entries(headers ?? {})
      .filter(([k]) => /^(content-type|soapaction|user-agent|accept)$/i.test(k)).map(([k, v]) => [k, String(v)]));
    const req = lib.request(u, { method, headers: { ...safeHeaders, ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}) }, timeout: Math.min(timeoutMs, 15000) }, (res) => {
      let size = 0;
      const chunks = [];
      res.on('data', (c) => { size += c.length; if (size > MAX_BODY) req.destroy(new Error('Response too large')); else chunks.push(c); });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

const ST = 'urn:schemas-upnp-org:device:MediaServer:1';

/** SSDP M-SEARCH: multicast, or unicast to one host (works across VLANs). */
export async function discoverMediaServers({ host, timeoutMs = 3000, extra = [] } = {}) {
  let dest = '239.255.255.250';
  if (host) {
    const name = host.replace(/^https?:\/\//, '').split('/')[0].replace(/:\d+$/, '');
    dest = net.isIP(name) ? name : (await dns.lookup(name, { family: 4 })).address;
    if (!isAllowedHost(dest, extra)) throw new Error('Only addresses on your local network can be searched');
  }
  const sock = dgram.createSocket('udp4');
  const found = new Set();
  sock.on('message', (m) => {
    const text = String(m);
    if (!/^HTTP\/1\.1 200/i.test(text)) return;
    const loc = /^location:\s*(\S+)/im.exec(text)?.[1];
    if (loc && /^https?:\/\//.test(loc)) found.add(loc);
  });
  await new Promise((r, j) => { sock.once('error', j); sock.bind(0, () => r()); });
  const msg = Buffer.from(`M-SEARCH * HTTP/1.1\r\nHOST: ${dest}:1900\r\nMAN: "ssdp:discover"\r\n${host ? '' : 'MX: 2\r\n'}ST: ${ST}\r\nUSER-AGENT: StreamSorcerer/0.1 UPnP/1.1\r\n\r\n`);
  for (let i = 0; i < 2; i++) sock.send(msg, 1900, dest);
  await new Promise((r) => setTimeout(r, Math.max(500, Math.min(timeoutMs, 10000))));
  sock.close();
  return [...found].sort();
}

/** Handle /api/fetch and /api/media-servers. Returns false for other paths. */
export function handleSearchApi(req, res, { allowedHosts = [], discover = discoverMediaServers, fetcher = proxyFetch } = {}) {
  const u = new URL(req.url, 'http://x');
  const json = (code, v) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(v));
  if (u.pathname === '/api/media-servers') {
    discover({ host: u.searchParams.get('host') || undefined, extra: allowedHosts })
      .then((list) => json(200, list), (e) => json(400, { error: e.message }));
    return true;
  }
  if (u.pathname === '/api/fetch') {
    if (req.method !== 'POST') { json(405, { error: 'POST only' }); return true; }
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > MAX_BODY) req.destroy(); });
    req.on('end', () => {
      let p;
      try { p = JSON.parse(raw); } catch { json(400, { error: 'Bad JSON' }); return; }
      if (!isAllowedFetch(p.url, allowedHosts)) { json(403, { error: 'Not an allowed address' }); return; }
      fetcher(p).then((r) => json(200, r), (e) => json(502, { error: e.message }));
    });
    return true;
  }
  return false;
}
