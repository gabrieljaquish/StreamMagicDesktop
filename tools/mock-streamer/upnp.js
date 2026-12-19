// Fake UPnP devices for development and tests:
//  * a media server (NAS) with ContentDirectory Browse, and Search unless `search: false`
//  * a renderer like the streamer's (port 8050): AVTransport, plus a ContentDirectory that
//    lists a "USB drive" (Browse only, no Search, like the CXN100 SE reports)
import http from 'node:http';

const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const arg = (xml, name) => { const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml); return m ? unesc(m[1]) : undefined; };

/** A small library: Bill Evans, Miles Davis, a playlist. Tracks point at `baseUrl`/media/<id>.flac. */
export function sampleLibrary() {
  const objs = [
    { id: 'music', parent: '0', container: true, cls: 'object.container.storageFolder', title: 'Music' },
    { id: 'artists', parent: 'music', container: true, cls: 'object.container.storageFolder', title: 'By Artist' },
    { id: 'ar-be', parent: 'artists', container: true, cls: 'object.container.person.musicArtist', title: 'Bill Evans Trio' },
    { id: 'ar-md', parent: 'artists', container: true, cls: 'object.container.person.musicArtist', title: 'Miles Davis' },
    { id: 'albums', parent: 'music', container: true, cls: 'object.container.storageFolder', title: 'Albums' },
    { id: 'al-pij', parent: 'albums', container: true, cls: 'object.container.album.musicAlbum', title: 'Portrait in Jazz', artist: 'Bill Evans Trio' },
    { id: 'al-wfd', parent: 'albums', container: true, cls: 'object.container.album.musicAlbum', title: 'Waltz for Debby', artist: 'Bill Evans Trio' },
    { id: 'al-kob', parent: 'albums', container: true, cls: 'object.container.album.musicAlbum', title: 'Kind of Blue', artist: 'Miles Davis' },
    { id: 'pl', parent: 'music', container: true, cls: 'object.container.storageFolder', title: 'Playlists' },
    { id: 'pl-late', parent: 'pl', container: true, cls: 'object.container.playlistContainer', title: 'Late Night Bill Evans' },
  ];
  const tracks = [
    ['al-pij', 1, 'Come Rain or Come Shine', 'Bill Evans Trio', 'Portrait in Jazz'],
    ['al-pij', 2, 'Autumn Leaves', 'Bill Evans Trio', 'Portrait in Jazz'],
    ['al-pij', 3, 'Witchcraft', 'Bill Evans Trio', 'Portrait in Jazz'],
    ['al-wfd', 2, 'Waltz for Debby', 'Bill Evans Trio', 'Waltz for Debby'],
    ['al-wfd', 1, 'My Foolish Heart', 'Bill Evans Trio', 'Waltz for Debby'],
    ['al-kob', 1, 'So What', 'Miles Davis', 'Kind of Blue'],
    ['al-kob', 2, 'Freddie Freeloader', 'Miles Davis', 'Kind of Blue'],
  ].map(([parent, n, title, artist, album], i) => ({ id: `t${i}`, parent, container: false, cls: 'object.item.audioItem.musicTrack', title, artist, album, n }));
  const playlist = ['t4', 't3'].map((ref, i) => ({ ...tracks.find((t) => t.id === ref), id: `pl-late-${i}`, file: ref, parent: 'pl-late', n: undefined }));
  return [...objs, ...tracks, ...playlist];
}

/**
 * A USB drive as the CXN100 SE lists it: one folder per drive, plain files in it, no album or
 * artist folders and no track numbers. `mount` changes the ids, as a replug does on the unit.
 */
export function usbLibrary(mount = 0) {
  const root = { id: `${mount}:0`, parent: '0', container: true, cls: 'object.container', title: 'USB DISK' };
  const tracks = [
    ['Minglewood Blues', 'Grateful Dead', '1977-05-08 Barton Hall'],
    ['Loser', 'Grateful Dead', '1977-05-08 Barton Hall'],
    ['Scarlet Begonias', 'Grateful Dead', '1977-05-08 Barton Hall'],
    ['Fire on the Mountain', 'Grateful Dead', '1977-05-08 Barton Hall'],
    ['Peggy-O', 'Jerry Garcia', 'Run for the Roses'],
  ].map(([title, artist, album], i) => ({ id: `${mount}:${i + 1}`, parent: root.id, container: false, cls: 'object.item.audioItem.musicTrack', title, artist, album, file: `usm${mount}-${i}` }));
  return [root, ...tracks];
}

/** Placeholder cover art: a gradient picked from the path, so each album looks different. */
function coverArt(path) {
  let h = 0;
  for (const c of path) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const a = h % 360, b = (a + 40 + (h >> 9) % 80) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${a} 45% 38%)"/><stop offset="1" stop-color="hsl(${b} 55% 16%)"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><circle cx="${90 + (h % 120)}" cy="${90 + ((h >> 5) % 120)}" r="${40 + (h >> 3) % 60}" fill="hsl(${b} 60% 70% / .18)"/></svg>`;
}

function didl(objs, baseUrl) {
  const body = objs.map((o) => {
    const common = `<dc:title>${esc(o.title)}</dc:title><upnp:class>${o.cls}</upnp:class>${o.artist ? `<upnp:artist role="AlbumArtist">${esc(o.artist)}</upnp:artist>` : ''}${o.album ? `<upnp:album>${esc(o.album)}</upnp:album>` : ''}`;
    if (o.container) return `<container id="${o.id}" parentID="${o.parent}" childCount="${o.children ?? 0}" restricted="1">${common}${o.cls.includes('album') ? `<upnp:albumArtURI>${baseUrl}/art/${o.id}.jpg</upnp:albumArtURI>` : ''}</container>`;
    return `<item id="${o.id}" parentID="${o.parent}" restricted="1">${common}${o.n ? `<upnp:originalTrackNumber>${o.n}</upnp:originalTrackNumber>` : ''}<res protocolInfo="http-get:*:audio/flac:*" duration="0:05:12.000" bitsPerSample="24" sampleFrequency="96000">${baseUrl}/media/${o.file ?? o.id}.flac</res></item>`;
  }).join('');
  return `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">${body}</DIDL-Lite>`;
}

/** Evaluate the subset of UPnP search criteria our client sends. */
function evalCriteria(c, o) {
  const fieldOf = (f) => ({ 'dc:title': o.title, 'upnp:artist': o.artist, 'dc:creator': o.artist, 'upnp:album': o.album, 'upnp:class': o.cls })[f] ?? '';
  const clauses = [...c.matchAll(/([\w:]+)\s+(contains|derivedfrom|=)\s+"((?:[^"\\]|\\.)*)"/g)];
  const cls = clauses.filter((m) => m[1] === 'upnp:class');
  const text = clauses.filter((m) => m[1] !== 'upnp:class');
  const unq = (s) => s.replace(/\\(.)/g, '$1').toLowerCase();
  const clsOk = cls.every((m) => (m[2] === 'derivedfrom' ? o.cls.startsWith(m[3]) : o.cls === m[3]));
  const textOk = !text.length || text.some((m) => String(fieldOf(m[1])).toLowerCase().includes(unq(m[3])));
  return clsOk && textOk;
}

export function createMockUpnp({ name = 'Mock NAS', udn = 'mock-nas', search = true, renderer = false, library: initial = sampleLibrary() } = {}) {
  let library = initial;
  const calls = [];
  let updateId = 7;
  const av = { uri: '', next: '', state: 'STOPPED' };
  let baseUrl = '';
  const countChildren = () => { for (const o of library) o.children = library.filter((x) => x.parent === o.id).length; };
  countChildren();
  const deviceType = renderer ? 'urn:schemas-upnp-org:device:MediaRenderer:1' : 'urn:schemas-upnp-org:device:MediaServer:1';
  const services = [['ContentDirectory', '/cd']].concat(renderer ? [['AVTransport', '/avt']] : []);
  const description = () => `<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><specVersion><major>1</major><minor>0</minor></specVersion><device><deviceType>${deviceType}</deviceType><friendlyName>${esc(name)}</friendlyName><manufacturer>Mock</manufacturer><modelName>Mock</modelName><UDN>uuid:${udn}</UDN><serviceList>${services.map(([s, p]) => `<service><serviceType>urn:schemas-upnp-org:service:${s}:1</serviceType><serviceId>urn:upnp-org:serviceId:${s}</serviceId><controlURL>${p}</controlURL><eventSubURL>${p}/evt</eventSubURL><SCPDURL>${p}.xml</SCPDURL></service>`).join('')}</serviceList></device></root>`;

  const reply = (res, action, svc, out) => res.writeHead(200, { 'Content-Type': 'text/xml; charset="utf-8"' }).end(
    `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action}Response xmlns:u="${svc}">${Object.entries(out).map(([k, v]) => `<${k}>${esc(v)}</${k}>`).join('')}</u:${action}Response></s:Body></s:Envelope>`);
  const fault = (res, code, desc) => res.writeHead(500, { 'Content-Type': 'text/xml' }).end(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><detail><UPnPError xmlns="urn:schemas-upnp-org:control-1-0"><errorCode>${code}</errorCode><errorDescription>${desc}</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>`);

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/description.xml') { res.writeHead(200, { 'Content-Type': 'text/xml' }).end(description()); return; }
      if (u.pathname.startsWith('/art/')) { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(coverArt(u.pathname)); return; }
      if (u.pathname.startsWith('/media/')) { res.writeHead(200, { 'Content-Type': 'audio/flac' }).end(''); return; }
      const action = /#(\w+)"?$/.exec(req.headers.soapaction ?? '')?.[1];
      if (req.method !== 'POST' || !action) { res.writeHead(404).end(); return; }
      calls.push({ path: u.pathname, action, body });
      if (u.pathname === '/cd') {
        const svc = 'urn:schemas-upnp-org:service:ContentDirectory:1';
        if (action === 'GetSearchCapabilities') return reply(res, action, svc, { SearchCaps: search ? 'dc:title,upnp:artist,upnp:album,upnp:class' : '' });
        if (action === 'GetSystemUpdateID') return reply(res, action, svc, { Id: String(updateId) });
        if (action === 'Browse') {
          const id = arg(body, 'ObjectID'); const start = Number(arg(body, 'StartingIndex')); const count = Number(arg(body, 'RequestedCount')) || 9999;
          const kids = library.filter((o) => o.parent === id);
          const page = kids.slice(start, start + count);
          return reply(res, action, svc, { Result: didl(page, baseUrl), NumberReturned: page.length, TotalMatches: kids.length, UpdateID: updateId });
        }
        if (action === 'Search') {
          if (!search) return fault(res, 401, 'Invalid Action');
          const c = arg(body, 'SearchCriteria'); const count = Number(arg(body, 'RequestedCount')) || 9999;
          const hits = library.filter((o) => evalCriteria(c, o)).slice(0, count);
          return reply(res, action, svc, { Result: didl(hits, baseUrl), NumberReturned: hits.length, TotalMatches: hits.length, UpdateID: updateId });
        }
      }
      if (u.pathname === '/avt') {
        const svc = 'urn:schemas-upnp-org:service:AVTransport:1';
        if (action === 'SetAVTransportURI') {
          // Like the CXN100 SE: a file that is no longer on the drive is refused.
          const uri = arg(body, 'CurrentURI');
          const m = uri.startsWith(`${baseUrl}/media/`) && /\/media\/(.+)\.flac$/.exec(uri);
          if (m && !library.some((o) => !o.container && (o.file ?? o.id) === m[1])) return fault(res, 402, 'Invalid args');
          av.uri = uri; av.next = ''; return reply(res, action, svc, {});
        }
        if (action === 'SetNextAVTransportURI') { av.next = arg(body, 'NextURI'); return reply(res, action, svc, {}); }
        if (action === 'Play') { av.state = 'PLAYING'; return reply(res, action, svc, {}); }
        if (action === 'Stop') { av.state = 'STOPPED'; return reply(res, action, svc, {}); }
        if (action === 'GetPositionInfo') return reply(res, action, svc, { Track: 1, TrackURI: av.uri, RelTime: '0:00:10' });
        if (action === 'GetTransportInfo') return reply(res, action, svc, { CurrentTransportState: av.state });
      }
      fault(res, 401, 'Invalid Action');
    });
  });

  return {
    server, calls, av,
    get library() { return library; },
    /**
     * Swap the library, like a USB drive being replugged: SystemUpdateID goes up. With
     * `restart`, it stays the same, as after the streamer reboots and its counter starts over.
     */
    remount(next, { restart = false } = {}) { library = next; countChildren(); if (!restart) updateId++; },
    /** Simulate the renderer moving on to the queued next track. */
    advance() { if (av.next) { av.uri = av.next; av.next = ''; } },
    get descriptionUrl() { return `${baseUrl}/description.xml`; },
    listen: (port = 0, host = '127.0.0.1') => new Promise((r) => server.listen(port, host, () => { baseUrl = `http://${host}:${server.address().port}`; r(server.address().port); })),
    close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); }),
  };
}
