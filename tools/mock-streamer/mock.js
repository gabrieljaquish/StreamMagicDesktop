// A fake StreamMagic device. Behaviour follows openapi/streammagic.yaml.
import http from 'node:http';
import { WebSocketServer } from 'ws';

/** `upnpDescriptionUrl`: where the streamer's own UPnP player (renderer + USB library) lives; see upnp.js. */
export function createMockStreamer({ upnpDescriptionUrl } = {}) {
  // Source list and shapes as reported by a real CXN100 SE (API 1.12).
  const sources = [
    ['IR', 'Internet Radio', 'stream.radio', false, 6], ['USB_AUDIO', 'USB Audio', 'digital.usb', true, 4],
    ['SPDIF_COAX', 'Coax', 'digital.coax', false, 1], ['SPDIF_TOSLINK', 'Optical', 'digital.toslink', false, 2],
    ['MEDIA_PLAYER', 'Media Library', 'stream.media', false, 14], ['AIRPLAY', 'AirPlay', 'stream.service.airplay', false, 7],
    ['SPOTIFY', 'Spotify', 'stream.service.spotify', true, 8], ['HDMI1', 'TV (eARC)', 'digital.arc', true, 3],
    ['BLUETOOTH', 'Bluetooth', 'bluetooth', true, 5], ['CAST', 'Google Cast', 'stream.service.cast', false, 11],
    ['ROON', 'Roon Ready', 'stream.service.roon', false, 12], ['TIDAL', 'TIDAL Connect', 'stream.service.tidal', true, 9],
    ['QPLAY', 'QPlay', 'stream.service.qplay', false, 13], ['QOBUZ', 'Qobuz Connect', 'stream.service.qobuz', true, 10],
  ].map(([id, name, cls, sel, order]) => ({ id, name, default_name: name, class: cls, nameable: cls.startsWith('digital'), ui_selectable: sel, ui_screen: 'NOW_PLAYING_FULL', description: name, description_locale: name, preferred_order: order,
    ...(cls.startsWith('digital') ? { tv_optimised: id === 'USB_AUDIO' ? 'fixed_off' : 'off' } : {}) }));
  const ZONED = new Set(['/zone/state', '/zone/play_state', '/zone/play_state/position', '/zone/now_playing', '/zone/audio', '/zone/audio/output']);

  const s = {
    '/system/info': { name: 'Mock Hi-Fi', model: 'CXN100 SE', timezone: 'America/New_York', locale: 'en_GB', udn: 'mock-udn', unit_id: 'mock0001', api: '1.12', setup: true, max_http_body_size: 524288 },
    '/system/sources': { sources },
    '/system/power': { power: 'ON', standby_mode: 'NETWORK', auto_power_down: 1200 },
    '/system/display': { brightness: 'bright' },
    '/system/update': { early_update: false, update_available: false, updating: false },
    '/zone/state': { source: 'SPOTIFY', power: true, pre_amp_mode: true, pre_amp_state: 'on', volume_percent: 35, volume_db: -45, volume_step: 35, mute: false, cbus: 'off' },
    '/zone/play_state': { state: 'play', presettable: true, position: 42, mode_repeat: 'off', mode_shuffle: 'off',
      metadata: { class: 'stream.service.spotify', source: 'SPOTIFY', title: 'So What', artist: 'Miles Davis', album: 'Kind of Blue', duration: 562, art_url: '', mqa: 'none' } },
    '/zone/play_state/position': { position: 42 },
    '/zone/now_playing': { state: 'PLAYING', source: { id: 'SPOTIFY', name: 'Spotify' }, allow_apd: false, listening_on: 'Listening on Mock Hi-Fi',
      display: { line1: 'So What', line2: 'Miles Davis', line3: 'Kind of Blue', format: 'Lossless', mqa: 'none', class: 'stream.service.spotify', progress: { position: 42, duration: 562 } },
      queue: { shuffle: 'off', repeat: 'off' }, controls: ['pause', 'play', 'play_pause', 'track_next', 'track_previous', 'toggle_shuffle', 'toggle_repeat', 'seek'] },
    '/zone/audio': { volume_limit_percent: 100, balance: 0, tilt_eq: { enabled: false, intensity: 15 },
      user_eq: { enabled: false, bands: [80, 120, 315, 800, 2000, 5000, 8000].map((freq, index) => ({ index, freq, gain: 0, q: index === 0 || index === 6 ? 0.8 : 1.24, filter: index === 0 ? 'LOWSHELF' : index === 6 ? 'HIGHSHELF' : 'PEAKING' })) } },
    '/zone/audio/output': { outputs: [] },
    '/system/network/state': { state: 'connected', type: 'wifi', name: 'Mock-IoT', ipv4: '127.0.0.1', internet: true, signal_bars: 3 },
    // Shape seen on a CXN100 SE: `current.signal` is a 0-100 quality score (no dBm anywhere).
    '/system/network/wireless': { current: { name: 'Mock-IoT', ssid: '4d6f636b2d496f54', signal: 89, frequency: 2437, encryption: 'wpa2-ccmp',
      bssid: '02:00:00:00:00:01', original_bssid: '02:00:00:00:00:01' }, available: [], only24GHz: false, bandwidth20MHz: false },
    '/system/sleep_timer': { active: false, duration: 0, remaining: 0, volume_ramp: 0, update_interval: 0 },
    '/system/zones': { zones: [{ id: 'ZONE1', name: 'Zone1' }] },
    '/queue/info': { total: 0, id_array_token: 0 },
    '/system/upnp': { devices: upnpDescriptionUrl ? [{ model: 'CXN100 SE', name: 'Mock Hi-Fi', manufacturer: 'Cambridge Audio', udn: 'mock-udn', description_url: upnpDescriptionUrl }] : [] },
    '/system/services': { services: [
      { service_id: 'amazon', supported: true, app_visible: false, version: 2 }, { service_id: 'qobuz', supported: true, app_visible: true, version: 2 },
      { service_id: 'tidal', supported: true, app_visible: true, version: 2 }, { service_id: 'deezer', supported: true, app_visible: false, version: 1 },
    ] },
    '/presets/list': { start: 1, end: 99, max_presets: 99, presettable: true, presets: [
      { id: 1, name: 'WBGO Jazz 88.3', type: 'Radio', class: 'stream.radio', state: 'OK', is_playing: false, airable_radio_id: 1001 },
      { id: 2, name: 'BBC Radio 3', type: 'Radio', class: 'stream.radio', state: 'OK', is_playing: false, airable_radio_id: 1002 },
      { id: 3, name: 'Kind of Blue', type: 'Spotify', class: 'stream.service.spotify', state: 'OK', is_playing: false },
    ] },
  };

  const subs = new Map(); // ws -> Set(path)
  const log = [];
  const body = (path, data) => ({ ...(ZONED.has(path) ? { zone: 'ZONE1' } : {}), ...(data === undefined ? {} : { data }) });
  const ok = (path, data) => ({ path, type: 'response', result: 200, message: 'OK', params: body(path, data) });
  const err = (path, code, message) => ({ path, type: 'response', result: 400, message: 'Request Failed', params: { code, message } });

  function push(path) {
    for (const [ws, paths] of subs) if (paths.has(path) && ws.readyState === 1)
      ws.send(JSON.stringify({ path, type: 'update', result: 200, message: 'OK', params: body(path, s[path]) }));
  }
  const set = (path, patch) => { s[path] = { ...s[path], ...patch }; push(path); };

  function handle(path, params = {}, ws) {
    log.push({ path, params });
    const p = { ...params };
    if ('update' in p) { // subscription
      if (ws) { if (!subs.has(ws)) subs.set(ws, new Set()); subs.get(ws).add(path); }
      return path in s ? ok(path, s[path]) : null; // the device answers a subscribe with current state
    }
    delete p.zone; delete p.match;
    const writes = Object.keys(p);
    if (path.endsWith('/spec')) return ok(path, { params: Object.keys(s[path.slice(0, -5)] ?? {}) });
    if (path === '/zone/play_control') {
      const ps = s['/zone/play_state'];
      if ('action' in p) {
        const a = p.action === 'toggle' ? (ps.state === 'play' ? 'pause' : 'play') : p.action;
        set('/zone/play_state', { state: a });
      } else if ('skip_track' in p) {
        set('/zone/play_state', { position: 0, metadata: { ...ps.metadata, title: `Track ${Math.floor(Math.random() * 100)}` } });
      } else if ('position' in p) {
        set('/zone/play_state', { position: Number(p.position) });
      } else if ('mode_shuffle' in p) {
        set('/zone/play_state', { mode_shuffle: p.mode_shuffle === 'toggle' ? (ps.mode_shuffle === 'off' ? 'all' : 'off') : p.mode_shuffle });
      } else if ('mode_repeat' in p) {
        set('/zone/play_state', { mode_repeat: p.mode_repeat === 'toggle' ? (ps.mode_repeat === 'off' ? 'all' : 'off') : p.mode_repeat });
      } else return err(path, 114, 'no control given');
      return ok(path);
    }
    if (path === '/system/sources' && writes.length) {
      if (!('source_id' in params)) return err(path, 113, "'source_id' value missing");
      const src = sources.find((x) => x.id === params.source_id);
      if (!src) return err(path, 112, "Invalid 'source_id' value");
      if ('name' in params && (!params.name || !src.nameable)) return err(path, 112, "Invalid 'name' value");
      for (const k of ['name', 'ui_selectable', 'tv_optimised', 'normalisation', 'power_control']) if (k in params) src[k] = k === 'ui_selectable' ? params[k] === true || params[k] === 'true' : params[k];
      push(path);
      return ok(path, s[path]);
    }
    if (path === '/zone/recall_preset') {
      const pr = s['/presets/list'].presets.find((x) => x.id === Number(p.preset));
      if (!pr) return err(path, 112, "Invalid 'preset' value");
      set('/zone/state', { source: pr.class === 'stream.radio' ? 'IR' : 'SPOTIFY' });
      set('/zone/play_state', { state: 'play', position: 0, metadata: { title: pr.name, station: pr.name, source: 'IR' } });
      return ok(path);
    }
    if (path === '/stream/radio') {
      set('/zone/state', { source: 'IR' });
      set('/zone/play_state', { state: 'play', position: 0, metadata: { title: p.name, station: p.name } });
      return ok(path);
    }
    if (!(path in s)) return { path, type: 'response', result: 404, message: 'Unknown path', params: { code: 13, message: 'Unknown path' } };
    if (writes.length === 0) return ok(path, s[path]);
    if (path === '/zone/state') {
      const z = s[path];
      if ('volume_percent' in p) p.volume_percent = Math.max(0, Math.min(100, Number(p.volume_percent)));
      if ('volume_percent' in p || 'volume_step_change' in p) p.mute = false; // real device unmutes on volume change
      if ('volume_step_change' in p) { p.volume_percent = Math.max(0, Math.min(100, z.volume_percent + Number(p.volume_step_change))); delete p.volume_step_change; }
      if ('mute' in p) p.mute = p.mute === true || p.mute === 'true';
      if ('source' in p && !sources.some((x) => x.id === p.source)) return err(path, 112, "Invalid 'source' value");
      if (p.source === 'HDMI1') set('/zone/now_playing', { state: 'NO_SIGNAL', source: { id: 'HDMI1', name: 'TV (eARC)' }, controls: [],
        display: { line1: 'TV (eARC)', line2: 'ARC', format: 'No signal', mqa: 'none', playback_source: 'TV (eARC)', class: 'digital.arc' } });
      else if (p.source) set('/zone/now_playing', { state: 'PLAYING', source: { id: p.source, name: p.source }, display: undefined });
    }
    if (path === '/system/power') {
      if ('power' in p) {
        const on = p.power === 'ON' || (p.power === 'toggle' && !s['/zone/state'].power);
        p.power = on ? 'ON' : 'NETWORK';
        set('/zone/state', { power: on, source: on ? 'SPOTIFY' : 'IDLE' });
        set('/zone/now_playing', on
          ? { state: 'PLAYING', source: { id: 'SPOTIFY', name: 'Spotify' }, prompt: undefined }
          : { state: 'PROMPT', source: { id: 'IDLE', name: 'Standby' }, prompt: { name: 'STANDBY', text: 'Standby', text_locale: 'Standby' }, controls: [] });
        set('/zone/play_state', on ? { state: 'play' } : { state: 'not_ready' });
      }
    }
    if (path === '/zone/audio') {
      const a = s[path];
      if ('user_eq' in p) { a.user_eq = { ...a.user_eq, enabled: p.user_eq === true || p.user_eq === 'true' }; delete p.user_eq; }
      if ('user_eq_bands' in p) {
        for (const part of String(p.user_eq_bands).split('|')) {
          const [i, filter, freq, gain, q] = part.split(',');
          const b = a.user_eq.bands[Number(i)];
          if (!b) continue;
          if (filter) b.filter = filter; if (freq) b.freq = Number(freq); if (gain) b.gain = Number(gain); if (q) b.q = Number(q);
        }
        delete p.user_eq_bands;
      }
      if ('tilt_eq' in p) { a.tilt_eq = { ...a.tilt_eq, enabled: p.tilt_eq === true || p.tilt_eq === 'true' }; delete p.tilt_eq; }
      if ('tilt_intensity' in p) { a.tilt_eq = { ...a.tilt_eq, intensity: Number(p.tilt_intensity) }; delete p.tilt_intensity; }
    }
    set(path, p);
    return ok(path);
  }

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (!u.pathname.startsWith('/smoip/')) { res.writeHead(404).end(); return; }
    const params = Object.fromEntries(u.searchParams);
    for (const k in params) if (/^-?\d+(\.\d+)?$/.test(params[k])) params[k] = Number(params[k]);
    const r = handle(u.pathname.slice(6), params);
    res.writeHead(r?.result ?? 400, { 'Content-Type': 'application/json' }).end(JSON.stringify(r?.params ?? {}));
  });
  const wss = new WebSocketServer({ server, path: '/smoip' });
  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(String(raw)); } catch { ws.send(JSON.stringify({ type: 'response', result: 400, message: 'Request Failed', params: { code: 2, message: 'Unable to parse request' } })); return; }
      if (!m.path) { ws.send(JSON.stringify({ type: 'response', result: 404, message: 'Unknown path', params: { code: 12, message: 'Missing path' } })); return; }
      const r = handle(m.path, m.params, ws);
      if (r) ws.send(JSON.stringify(r));
    });
    ws.on('close', () => subs.delete(ws));
  });
  const tick = setInterval(() => {
    const ps = s['/zone/play_state'];
    if (ps.state === 'play') { ps.position = (ps.position ?? 0) + 1; s['/zone/play_state/position'] = { position: ps.position }; push('/zone/play_state/position'); }
  }, 1000);
  server.on('close', () => clearInterval(tick));

  return {
    server, state: s, log,
    listen: (port = 0, host = '127.0.0.1') => new Promise((r) => server.listen(port, host, () => r(server.address().port))),
    close: () => new Promise((r) => { for (const c of wss.clients) c.terminate(); wss.close(); server.close(() => r()); }),
  };
}
