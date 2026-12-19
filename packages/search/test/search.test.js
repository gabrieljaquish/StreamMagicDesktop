import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockUpnp, usbLibrary } from '@streamsorcerer/mock-streamer/upnp.js';
import {
  SearchEngine, SearchLibrary, Player, mergeCatalogs, RadioSearchProvider, UpnpSearchProvider, loadDevice, parseDidl, completion, suggestions, normalizeSettings,
} from '../dist/index.js';

/** Node's fetch as a Net; radio-browser answered by a stub. */
function makeNet({ radio = [], discover = [] } = {}) {
  const radioCalls = [];
  return {
    radioCalls,
    async fetchText(url, init = {}) {
      if (url.includes('radio-browser')) {
        radioCalls.push(url);
        if (url.includes('de2.')) return { status: 503, text: '' }; // first mirror down: falls over to the next
        return { status: 200, text: JSON.stringify(radio) };
      }
      const r = await fetch(url, { method: init.method, headers: init.headers, body: init.body, signal: init.signal });
      return { status: r.status, text: await r.text() };
    },
    async discoverMediaServers() { return discover; },
  };
}

const STATIONS = [
  { stationuuid: 'a', name: 'Bill Evans Radio', url_resolved: 'http://s/1.mp3', country: 'France', tags: 'jazz,piano', codec: 'MP3', bitrate: 128 },
  { stationuuid: 'b', name: 'Jazz FM', url: 'http://s/2.aac', country: 'UK' },
];

test('server-side Search returns typed results from a media server', async () => {
  const nas = createMockUpnp(); await nas.listen();
  const net = makeNet();
  const p = new UpnpSearchProvider(net, await loadDevice(net, nas.descriptionUrl));
  const r = await p.search('Bill Evans', { limit: 10 });
  const kinds = new Set(r.map((x) => x.kind));
  assert.ok(kinds.has('artist') && kinds.has('album') && kinds.has('song') && kinds.has('playlist'), [...kinds].join());
  const song = r.find((x) => x.title === 'Autumn Leaves');
  assert.equal(song.subtitle, 'Bill Evans Trio · Portrait in Jazz');
  assert.equal(song.quality, 'FLAC · 24-bit / 96 kHz');
  assert.equal(song.durationS, 312);
  assert.equal(song.play.type, 'upnp-item');
  assert.ok(nas.calls.some((c) => c.action === 'Search'));
  await nas.close();
});

test('a server that cannot search is indexed with Browse (the streamer’s USB library)', async (t) => {
  const usb = createMockUpnp({ name: 'Hi-Fi', udn: 'streamer', search: false, renderer: true }); await usb.listen();
  t.after(() => usb.close());
  const net = makeNet();
  const p = new UpnpSearchProvider(net, await loadDevice(net, usb.descriptionUrl), 'usb');
  const r = await p.search('waltz', { limit: 10 });
  // Songs match on title, artist or album; each file is listed once even though a playlist repeats it.
  assert.deepEqual(r.map((x) => `${x.kind}:${x.title}`).sort(), ['album:Waltz for Debby', 'song:My Foolish Heart', 'song:Waltz for Debby']);
  assert.ok(r.every((x) => x.source === 'usb'));
  const browses = usb.calls.filter((c) => c.action === 'Browse').length;
  await p.search('kind of', { limit: 10 });
  assert.equal(usb.calls.filter((c) => c.action === 'Browse').length, browses, 'second search reuses the index');
  assert.ok(!usb.calls.some((c) => c.action === 'Search'));
});

test('a USB drive with only files gets albums and artists built from track tags', async (t) => {
  const usb = createMockUpnp({ name: 'Hi-Fi', udn: 'streamer', search: false, renderer: true, library: usbLibrary() }); await usb.listen();
  t.after(() => usb.close());
  const net = makeNet();
  const p = new UpnpSearchProvider(net, await loadDevice(net, usb.descriptionUrl), 'usb');
  const r = await p.search('grateful', { limit: 10 });
  const album = r.find((x) => x.kind === 'album');
  assert.equal(album.title, '1977-05-08 Barton Hall');
  assert.equal(album.subtitle, 'Grateful Dead');
  assert.equal(album.play.type, 'upnp-tracks');
  assert.deepEqual(album.play.tracks.map((x) => x.title), ['Minglewood Blues', 'Loser', 'Scarlet Begonias', 'Fire on the Mountain'], 'listing order when there are no track numbers');
  assert.match(album.play.tracks[0].didl, /^<DIDL-Lite/);
  const artist = r.find((x) => x.kind === 'artist');
  assert.equal(artist.title, 'Grateful Dead');
  assert.equal(artist.subtitle, '4 songs');
  assert.equal(r.filter((x) => x.kind === 'song').length, 4);
  // Albums the server lists as folders are not repeated from tags.
  const nas = createMockUpnp({ search: false }); await nas.listen();
  t.after(() => nas.close());
  const n = new UpnpSearchProvider(net, await loadDevice(net, nas.descriptionUrl));
  const albums = await n.search('Kind of Blue', { limit: 10, kinds: ['album'] });
  assert.deepEqual(albums.map((x) => x.play.type), ['upnp-container']);
});

test('a replugged USB drive is re-indexed on the next search, not served stale', async (t) => {
  const usb = createMockUpnp({ name: 'Hi-Fi', udn: 'streamer', search: false, renderer: true, library: usbLibrary(0) }); await usb.listen();
  t.after(() => usb.close());
  const net = makeNet();
  const p = new UpnpSearchProvider(net, await loadDevice(net, usb.descriptionUrl), 'usb');
  const [before] = await p.search('scarlet', { limit: 10 });
  assert.match(before.play.url, /usm0-2\.flac$/);
  usb.remount(usbLibrary(1));
  await new Promise((r) => setTimeout(r, 3100));
  const [after] = await p.search('scarlet', { limit: 10 });
  assert.match(after.play.url, /usm1-2\.flac$/, 'new file path after the remount');
  assert.notEqual(after.key, before.key);
});

test('radio: directory results plus matching presets, failing over between mirrors', async () => {
  const net = makeNet({ radio: STATIONS });
  const presets = [{ id: 4, name: 'Bill Evans Tribute', type: 'Radio', class: 'stream.radio' }, { id: 5, name: 'Bill Evans album', type: 'Spotify', class: 'stream.service.spotify' }];
  const p = new RadioSearchProvider(net, () => presets);
  const r = await p.search('bill evans', { limit: 5 });
  assert.equal(r[0].play.type, 'preset');
  assert.equal(r[0].title, 'Bill Evans Tribute');
  assert.ok(!r.some((x) => x.title === 'Bill Evans album'), 'non-radio presets are not stations');
  const st = r.find((x) => x.title === 'Bill Evans Radio');
  assert.equal(st.kind, 'station');
  assert.deepEqual(st.play, { type: 'radio-url', name: 'Bill Evans Radio', url: 'http://s/1.mp3' });
  assert.equal(st.subtitle, 'jazz, piano · France');
  assert.equal(net.radioCalls.length, 2);
  assert.match(net.radioCalls[1], /name=bill\+evans/);
});

test('engine merges, ranks, and reports progress per provider', async () => {
  const nas = createMockUpnp(); await nas.listen();
  const net = makeNet({ radio: STATIONS });
  const settings = normalizeSettings({ servers: [{ url: nas.descriptionUrl, enabled: true }] });
  const lib = new SearchLibrary({ net, getSettings: () => settings, getStreamerDescriptionUrl: () => undefined, getPresets: () => [] });
  const engine = new SearchEngine(() => []);
  const providers = await lib.providers();
  assert.deepEqual(providers.map((p) => p.source), ['local', 'radio']);
  const e2 = new SearchEngine(() => providers);
  const updates = [];
  const done = await new Promise((resolve) => e2.run('Bill Evans', { limit: 10, onUpdate: (u) => { updates.push(u); if (u.done) resolve(u); } }));
  assert.ok(updates[0].pending.length === 2);
  assert.equal(done.errors.length, 0);
  assert.equal(done.results[0].kind, 'artist', 'exact artist match ranks first');
  assert.equal(done.results[0].title, 'Bill Evans Trio');
  assert.ok(done.results.some((r) => r.kind === 'station'));
  const sug = suggestions(done.results, 6);
  assert.equal(sug.length, 6);
  assert.ok(new Set(sug.map((s) => s.kind)).size >= 4, 'dropdown mixes kinds');
  assert.equal(completion(done.results, 'Bill E'), 'Bill Evans Trio');
  assert.equal((await engine.search('x', { limit: 1 })).done, true);
  await nas.close();
});

test('turning a source off in settings removes it from search', async () => {
  const net = makeNet({ radio: STATIONS });
  const settings = normalizeSettings({ sources: { radio: false } });
  const lib = new SearchLibrary({ net, getSettings: () => settings, getStreamerDescriptionUrl: () => undefined, getPresets: () => [] });
  assert.deepEqual(await lib.providers(), []);
});

test('a slow or failing provider does not block the others', async () => {
  const fast = { id: 'f', source: 'local', name: 'Fast', search: async () => [{ key: 'k', source: 'local', kind: 'song', title: 'Hit', play: { type: 'none' } }] };
  const broken = { id: 'b', source: 'radio', name: 'Broken', search: async () => { throw new Error('down'); } };
  const slow = { id: 's', source: 'usb', name: 'Slow', search: (q, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted')))) };
  const e = new SearchEngine(() => [fast, broken, slow]);
  const seen = [];
  const cancel = e.run('hit', { limit: 5, softTimeoutMs: 30, hardTimeoutMs: 80, onUpdate: (u) => seen.push(u) });
  await new Promise((r) => setTimeout(r, 150));
  cancel();
  assert.ok(seen.some((u) => u.results.length === 1 && u.pending.includes('Slow')));
  assert.ok(seen.some((u) => u.slow.includes('Slow')));
  const last = seen.at(-1);
  assert.ok(last.done);
  assert.deepEqual(last.errors.map((x) => x.provider).sort(), ['Broken', 'Slow']);
});

test('discovery skips renderers and the streamer itself', async () => {
  const nas = createMockUpnp(); await nas.listen();
  const r = createMockUpnp({ name: 'Some speaker', udn: 'spk', renderer: true }); await r.listen();
  const net = makeNet({ discover: [nas.descriptionUrl, r.descriptionUrl, nas.descriptionUrl] });
  const lib = new SearchLibrary({ net, getSettings: () => normalizeSettings({}), getStreamerDescriptionUrl: () => undefined, getPresets: () => [] });
  const found = await lib.discover();
  assert.deepEqual(found.map((f) => f.name), ['Mock NAS']);
  await nas.close(); await r.close();
});

test('playing an album queues it on the streamer’s UPnP player, in track order', async () => {
  const nas = createMockUpnp(); await nas.listen();
  const hifi = createMockUpnp({ name: 'Hi-Fi', udn: 'streamer', search: false, renderer: true, library: [] }); await hifi.listen();
  const net = makeNet();
  const settings = normalizeSettings({ sources: { usb: false, radio: false }, servers: [{ url: nas.descriptionUrl, enabled: true }] });
  const lib = new SearchLibrary({ net, getSettings: () => settings, getStreamerDescriptionUrl: () => hifi.descriptionUrl, getPresets: () => [] });
  const radioCalls = [];
  const player = new Player({
    net, pollMs: 20, getStreamerDescriptionUrl: () => hifi.descriptionUrl, contentDirectory: (id) => lib.contentDirectory(id),
    streamer: { playRadioUrl: async (n, u) => radioCalls.push([n, u]), recallPreset: async (id) => radioCalls.push(['preset', id]) },
  });
  const [p] = await lib.providers();
  const album = (await p.search('Waltz for Debby', { limit: 5, kinds: ['album'] }))[0];
  await player.play(album);
  assert.match(hifi.av.uri, /t4\.flac$/, 'track 1 (My Foolish Heart) first');
  assert.match(hifi.av.next, /t3\.flac$/);
  assert.equal(hifi.av.state, 'PLAYING');
  const set = hifi.calls.find((c) => c.action === 'SetAVTransportURI');
  assert.match(set.body, /&lt;DIDL-Lite/, 'metadata is sent as escaped DIDL');
  hifi.advance();
  await new Promise((r) => setTimeout(r, 80));
  player.dispose();
  // An album built from tags plays as a queue too.
  await player.play({ key: 'a', source: 'usb', kind: 'album', title: 'A', play: { type: 'upnp-tracks', serverId: 'streamer', tracks: [{ url: 'http://x/1.flac', didl: '<item/>', title: '1' }, { url: 'http://x/2.flac', didl: '<item/>', title: '2' }] } });
  assert.equal(hifi.av.uri, 'http://x/1.flac');
  assert.equal(hifi.av.next, 'http://x/2.flac');
  player.dispose();
  await player.play({ key: 'r', source: 'radio', kind: 'station', title: 'X', play: { type: 'radio-url', name: 'X', url: 'http://s/x' } });
  assert.deepEqual(radioCalls, [['X', 'http://s/x']]);
  await nas.close(); await hifi.close();
});

test('DIDL parsing handles entities, roles and missing res', () => {
  const objs = parseDidl('<DIDL-Lite><item id="1" parentID="0"><dc:title>Rock &amp; Roll</dc:title><upnp:artist role="Performer">A</upnp:artist><upnp:artist role="AlbumArtist">B</upnp:artist><upnp:class>object.item.audioItem.musicTrack</upnp:class></item></DIDL-Lite>');
  assert.equal(objs[0].title, 'Rock & Roll');
  assert.equal(objs[0].artist, 'B');
  assert.equal(objs[0].res, undefined);
});

test('media browser: catalog by album, artist and song, folders, and album tracks', async (t) => {
  const usb = createMockUpnp({ name: 'Hi-Fi', udn: 'streamer', search: false, renderer: true, library: usbLibrary() }); await usb.listen();
  const nas = createMockUpnp(); await nas.listen();
  t.after(() => Promise.all([usb.close(), nas.close()]));
  const net = makeNet();
  const settings = normalizeSettings({ sources: { local: false, usb: false }, servers: [{ url: nas.descriptionUrl, name: 'NAS', enabled: false }] });
  const lib = new SearchLibrary({ net, getSettings: () => settings, getStreamerDescriptionUrl: () => usb.descriptionUrl, getPresets: () => [] });
  const sources = await lib.browseSources();
  assert.deepEqual(sources.map((s) => [s.source, s.name]), [['usb', 'USB on the streamer'], ['local', 'Mock NAS']], 'listed even when left out of search');

  const usbCat = await sources[0].provider.catalog();
  assert.deepEqual(usbCat.albums.map((a) => a.title), ['1977-05-08 Barton Hall', 'Run for the Roses']);
  assert.deepEqual(usbCat.artists.map((a) => [a.name, a.songs]), [['Grateful Dead', 4], ['Jerry Garcia', 1]]);
  assert.equal(usbCat.songs.length, 5);
  assert.equal((await sources[0].provider.albumTracks(usbCat.albums[0])).length, 4);
  const top = await sources[0].provider.browseFolder();
  assert.deepEqual(top.map((e) => [e.title, e.container]), [['USB DISK', true]]);
  const files = await sources[0].provider.browseFolder(top[0].id);
  assert.equal(files.length, 5);
  assert.ok(files.every((f) => f.result?.play.type === 'upnp-item'));

  const nasCat = await sources[1].provider.catalog();
  const kob = nasCat.albums.find((a) => a.title === 'Kind of Blue');
  assert.equal(kob.containerId, 'al-kob');
  assert.deepEqual((await sources[1].provider.albumTracks(kob)).map((s) => s.title), ['So What', 'Freddie Freeloader']);
  assert.ok(nasCat.artists.some((a) => a.name === 'Bill Evans Trio' && a.songs === 5));

  // Clicking a track plays it and queues the rest of the folder.
  const player = new Player({ net, pollMs: 20, getStreamerDescriptionUrl: () => usb.descriptionUrl, contentDirectory: (id) => lib.contentDirectory(id), streamer: { playRadioUrl: async () => {}, recallPreset: async () => {} } });
  t.after(() => player.dispose());
  await player.playList(files.map((f) => f.result), 1);
  assert.match(usb.av.uri, /usm0-1\.flac$/);
  assert.match(usb.av.next, /usm0-2\.flac$/);
});

test('All music: catalogs from several libraries merge, same album listed once', async (t) => {
  const usb = createMockUpnp({ name: 'Hi-Fi', udn: 'streamer', search: false, renderer: true, library: usbLibrary() }); await usb.listen();
  const a = createMockUpnp({ name: 'NAS A', udn: 'a' }); await a.listen();
  const b = createMockUpnp({ name: 'NAS B', udn: 'b' }); await b.listen();
  t.after(() => Promise.all([usb.close(), a.close(), b.close()]));
  const net = makeNet();
  const parts = [];
  for (const [srv, name] of [[a, 'NAS A'], [b, 'NAS B'], [usb, 'USB']]) {
    const p = new UpnpSearchProvider(net, await loadDevice(net, srv.descriptionUrl), srv === usb ? 'usb' : 'local', name);
    parts.push({ name, catalog: await p.catalog() });
  }
  const all = mergeCatalogs(parts);
  const kob = all.albums.filter((x) => x.title === 'Kind of Blue');
  assert.equal(kob.length, 1);
  assert.equal(kob[0].provider.name, 'NAS A');
  assert.deepEqual(kob[0].alsoOn, ['NAS B']);
  assert.deepEqual((await kob[0].provider.albumTracks(kob[0])).map((s) => s.title), ['So What', 'Freddie Freeloader']);
  assert.ok(all.albums.some((x) => x.title === '1977-05-08 Barton Hall'));
  assert.equal(all.artists.find((x) => x.name === 'Miles Davis').songs, 4, 'counts add up across libraries');
  assert.equal(all.songs.filter((s) => s.title === 'So What').length, 1);
  const pij = all.songs.filter((s) => s.subtitle === 'Bill Evans Trio · Portrait in Jazz').map((s) => s.title);
  assert.deepEqual(pij, ['Come Rain or Come Shine', 'Autumn Leaves', 'Witchcraft'], 'track order kept');
});

test('All music: of two copies of an album, the one with cover art is played', () => {
  const mk = (name, art) => ({ key: name, title: 'Kind of Blue', artist: 'Miles Davis', artUrl: art, result: {}, provider: { name, albumTracks: async () => [] } });
  const cat = (a) => ({ albums: [a], artists: [], songs: [], complete: true });
  const [album] = mergeCatalogs([{ name: 'USB', catalog: cat(mk('USB')) }, { name: 'NAS', catalog: cat(mk('NAS', 'http://x/a.jpg')) }]).albums;
  assert.equal(album.provider.name, 'NAS');
  assert.deepEqual(album.alsoOn, ['USB']);
});

test('after the streamer restarts (same update counter, new file paths) play finds the tracks again', async (t) => {
  const usb = createMockUpnp({ name: 'Hi-Fi', udn: 'streamer', search: false, renderer: true, library: usbLibrary(0) }); await usb.listen();
  t.after(() => usb.close());
  const net = makeNet();
  const settings = normalizeSettings({ sources: { usb: true, local: false, radio: false } });
  const lib = new SearchLibrary({ net, getSettings: () => settings, getStreamerDescriptionUrl: () => usb.descriptionUrl, getPresets: () => [] });
  const player = new Player({ net, pollMs: 20, getStreamerDescriptionUrl: () => usb.descriptionUrl, contentDirectory: (id) => lib.contentDirectory(id), relocate: (x) => lib.relocate(x), streamer: { playRadioUrl: async () => {}, recallPreset: async () => {} } });
  t.after(() => player.dispose());
  const [src] = await lib.browseSources();
  const album = (await src.provider.catalog()).albums[0];
  usb.remount(usbLibrary(1), { restart: true });
  await player.play(album.result);
  assert.match(usb.av.uri, /usm1-0\.flac$/, 'played from the new path');
  assert.match(usb.av.next, /usm1-1\.flac$/);
  // A file that is really gone gives a clear message.
  usb.remount([usbLibrary(2)[0]], { restart: true });
  await assert.rejects(player.play(album.result), /no longer on that drive/);
});

test('the streamer’s own media server gets one request at a time', async (t) => {
  const usb = createMockUpnp({ name: 'Hi-Fi', udn: 'streamer', search: false, renderer: true, library: usbLibrary() }); await usb.listen();
  t.after(() => usb.close());
  let inFlight = 0, most = 0;
  const base = makeNet();
  const net = { ...base, async fetchText(url, init) { inFlight++; most = Math.max(most, inFlight); try { return await base.fetchText(url, init); } finally { inFlight--; } } };
  const p = new UpnpSearchProvider(net, await loadDevice(net, usb.descriptionUrl), 'usb');
  await Promise.all([p.catalog(), p.search('loser', { limit: 5 }), p.browseFolder('0')]);
  assert.equal(most, 1);
});
