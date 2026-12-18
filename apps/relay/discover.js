// Find StreamMagic streamers on the LAN for the web app. Same approach as the desktop app:
// ask mDNS for AirPlay and HTTP adverts, then confirm each IPv4 with GET /smoip/system/info.
import http from 'node:http';
import mdnsFactory from 'multicast-dns';

export function probe(host, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get({ host, port: 80, path: '/smoip/system/info', timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; if (body.length > 256 * 1024) req.destroy(); });
      res.on('end', () => {
        try {
          const d = JSON.parse(body).data;
          resolve(d?.model && d?.api ? { host, name: d.name ?? d.model, model: d.model } : null);
        } catch { resolve(null); }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

export async function discover({ waitMs = 2500, mdnsFactoryFn = mdnsFactory } = {}) {
  const mdns = mdnsFactoryFn();
  const ips = new Set();
  const skip = new Set(); // hosts whose AirPlay advert names another manufacturer
  mdns.on('response', (res) => {
    const recs = [...(res.answers ?? []), ...(res.additionals ?? [])];
    const txt = recs.filter((r) => r.type === 'TXT').flatMap((r) => (Array.isArray(r.data) ? r.data : [r.data]).map(String));
    const manu = txt.find((t) => t.startsWith('manufacturer='));
    const ours = !manu || /cambridge/i.test(manu);
    for (const r of recs) if (r.type === 'A') (ours ? ips : skip).add(r.data);
  });
  for (const name of ['_airplay._tcp.local', '_http._tcp.local']) mdns.query({ questions: [{ name, type: 'PTR' }] });
  await new Promise((r) => setTimeout(r, waitMs));
  mdns.destroy();
  const results = await Promise.all([...ips].map((ip) => probe(ip)));
  return results.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}
