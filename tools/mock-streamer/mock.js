// A fake StreamMagic device. Behaviour follows openapi/streammagic.yaml.
import http from 'node:http';
import { WebSocketServer } from 'ws';

export function createMockStreamer() {
  const sources = [
    ['SPOTIFY', 'Spotify'], ['AIRPLAY', 'AirPlay'], ['CAST', 'Chromecast'], ['TIDAL', 'TIDAL'],
    ['QOBUZ', 'Qobuz'], ['ROON', 'Roon Ready'], ['MEDIA_PLAYER', 'Media Library'], ['IR', 'Internet Radio'],
    ['USB_AUDIO', 'USB Audio'], ['SPDIF_COAX', 'Digital Co-axial'], ['SPDIF_TOSLINK', 'Digital Optical'],
  ].map(([id, name], i) => ({ id, name, default_name: name, nameable: true, ui_selectable: true, description: name, description_locale: name, preferred_order: i }));

  const s = {
    '/system/info': { name: 'Living Room CXN100', model: 'CXN100', timezone: 'America/New_York', locale: 'en_US', udn: 'uuid:mock', unit_id: 'MOCK0001', api: '1.8' },
    '/system/sources': { sources },
    '/system/power': { power: 'ON' },
    '/system/display': { brightness: 'bright' },
    '/system/update': { early_update: false, update_available: false, updating: false },
    '/zone/state': { source: 'SPOTIFY', power: true, pre_amp_mode: true, pre_amp_state: true, volume_percent: 35, volume_db: -45, volume_step: 35, mute: false, cbus: 'off', standby_mode: 'NETWORK', auto_power_down: 1200 },
    '/zone/play_state': { state: 'play', presettable: true, position: 42, mode_repeat: 'off', mode_shuffle: 'off',
      metadata: { class: 'stream.service.spotify', source: 'SPOTIFY', title: 'So What', artist: 'Miles Davis', album: 'Kind of Blue', duration: 562, codec: 'Vorbis', sample_rate: 44100, sample_format: '16bit', bitrate: 320, lossless: false, art_url: '' } },
    '/zone/play_state/position': { position: 42 },
    '/zone/now_playing': { controls: ['pause', 'play', 'play_pause', 'track_next', 'track_previous', 'toggle_shuffle', 'toggle_repeat', 'seek'] },
    '/zone/audio': { volume_limit_percent: 100, balance: 0, pipeline: 'DSP', tilt_eq: { enabled: false, intensity: 0 },
      user_eq: { enabled: false, bands: [80, 120, 315, 800, 2000, 5000, 8000].map((freq, index) => ({ index, freq, gain: 0, q: index === 0 || index === 6 ? 0.8 : 1.24, filter: index === 0 ? 'LOWSHELF' : index === 6 ? 'HIGHSHELF' : 'PEAKING' })) } },
    '/zone/audio/output': { outputs: [{ id: 'analogue', name: 'Analogue' }, { id: 'digital', name: 'Digital' }] },
    '/presets/list': { start: 1, end: 99, max_presets: 99, presettable: true, presets: [
      { id: 1, name: 'WBGO Jazz 88.3', type: 'Radio', class: 'stream.radio', state: 'OK', is_playing: false, airable_radio_id: 1001 },
      { id: 2, name: 'BBC Radio 3', type: 'Radio', class: 'stream.radio', state: 'OK', is_playing: false, airable_radio_id: 1002 },
      { id: 3, name: 'Kind of Blue', type: 'Spotify', class: 'stream.service.spotify', state: 'OK', is_playing: false },
    ] },
  };

  const subs = new Map(); // ws -> Set(path)
  const log = [];
  const ok = (path, data) => ({ path, type: 'response', result: 200, message: 'OK', params: data === undefined ? {} : { data } });
  const err = (path, code, message) => ({ path, type: 'response', result: 400, message: 'Request Failed', params: { code, message } });

  function push(path) {
    for (const [ws, paths] of subs) if (paths.has(path) && ws.readyState === 1)
      ws.send(JSON.stringify({ path, type: 'update', result: 200, message: 'OK', params: { data: s[path] } }));
  }
  const set = (path, patch) => { s[path] = { ...s[path], ...patch }; push(path); };

  function handle(path, params = {}, ws) {
    log.push({ path, params });
    const p = { ...params };
    if ('update' in p) { // subscription
      if (ws) { if (!subs.has(ws)) subs.set(ws, new Set()); subs.get(ws).add(path); }
      return null;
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
    if (!(path in s)) return { path, type: 'response', result: 404, message: 'Not Found', params: {} };
    if (writes.length === 0) return ok(path, s[path]);
    if (path === '/zone/state') {
      const z = s[path];
      if ('volume_percent' in p) p.volume_percent = Math.max(0, Math.min(100, Number(p.volume_percent)));
      if ('volume_step_change' in p) { p.volume_percent = Math.max(0, Math.min(100, z.volume_percent + Number(p.volume_step_change))); delete p.volume_step_change; }
      if ('mute' in p) p.mute = p.mute === true || p.mute === 'true';
      if ('source' in p && !sources.some((x) => x.id === p.source)) return err(path, 112, "Invalid 'source' value");
    }
    if (path === '/system/power') {
      if ('power' in p) set('/zone/state', { power: p.power === 'ON' });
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
    res.writeHead(r?.result === 200 ? 200 : 400, { 'Content-Type': 'application/json' }).end(JSON.stringify(r));
  });
  const wss = new WebSocketServer({ server, path: '/smoip' });
  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(String(raw)); } catch { return; }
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
