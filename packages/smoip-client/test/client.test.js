import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createMockStreamer } from '@streamsorcerer/mock-streamer/mock.js';
import { StreamMagicClient, WebSocketTransport, eqBandsToParam } from '../dist/index.js';

async function setup() {
  const mock = createMockStreamer();
  const port = await mock.listen();
  const client = new StreamMagicClient({ transportFactory: () => new WebSocketTransport(`ws://127.0.0.1:${port}/smoip`, WebSocket) });
  await client.connect();
  return { mock, client };
}
const waitFor = async (fn, ms = 2000) => {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 10)); }
};

test('connects and loads state', async () => {
  const { mock, client } = await setup();
  assert.equal(client.status, 'connected');
  assert.equal(client.state.info.model, 'CXN100 SE');
  assert.ok(client.state.sources.length > 5);
  assert.equal(client.state.zone.volume_percent, 35);
  assert.equal(client.state.presets.presets.length, 3);
  await client.disconnect(); await mock.close();
});

test('commands update state through push updates', async () => {
  const { mock, client } = await setup();
  await client.setVolume(60);
  await waitFor(() => client.state.zone.volume_percent === 60);
  await client.setMute(true);
  await waitFor(() => client.state.zone.mute === true);
  await client.togglePlay();
  await waitFor(() => client.state.playState.state === 'pause');
  await client.setSource('TIDAL');
  await waitFor(() => client.state.zone.source === 'TIDAL');
  await client.recallPreset(1);
  await waitFor(() => client.state.playState.metadata.title === 'WBGO Jazz 88.3');
  assert.deepEqual(mock.log.find((l) => l.path === '/zone/play_control').params, { match: 'none', zone: 'ZONE1', action: 'toggle' });
  await client.disconnect(); await mock.close();
});

test('device errors reject with code', async () => {
  const { mock, client } = await setup();
  await assert.rejects(client.setSource('NOPE'), (e) => e.code === 112);
  await client.disconnect(); await mock.close();
});

test('reconnects after the device drops', async () => {
  const mock = createMockStreamer();
  const port = await mock.listen();
  const client = new StreamMagicClient({ transportFactory: () => new WebSocketTransport(`ws://127.0.0.1:${port}/smoip`, WebSocket) });
  await client.connect();
  await mock.close();
  await waitFor(() => client.status === 'reconnecting');
  const mock2 = createMockStreamer();
  await mock2.listen(port);
  await waitFor(() => client.status === 'connected', 5000);
  await client.disconnect(); await mock2.close();
});

test('eq band param format', () => {
  assert.equal(eqBandsToParam([{ index: 0, gain: 3 }, { index: 1, filter: 'PEAKING', freq: 120, gain: -1.25, q: 1.24 }]), '0,,,3.0,|1,PEAKING,120,-1.3,1.24');
});

test('source settings: show/hide and rename', async () => {
  const { mock, client } = await setup();
  try {
    await client.setSourceSettings('QPLAY', { ui_selectable: true });
    await waitFor(() => client.state.sources.find((s) => s.id === 'QPLAY').ui_selectable === true);
    await client.setSourceSettings('SPDIF_TOSLINK', { name: 'Turntable' });
    await waitFor(() => client.state.sources.find((s) => s.id === 'SPDIF_TOSLINK').name === 'Turntable');
    await assert.rejects(client.setSourceSettings('SPDIF_TOSLINK', { name: '' }), (e) => e.code === 112);
    assert.deepEqual(mock.log.find((l) => l.params?.source_id === 'QPLAY').params, { source_id: 'QPLAY', ui_selectable: true });
  } finally { await client.disconnect(); await mock.close(); }
});

test('livePosition: stale progress from an earlier track is ignored, and a run-past-the-end resyncs', () => {
  const client = new StreamMagicClient({ transportFactory: () => { throw new Error('unused'); } });
  const t0 = 1_000_000;
  const s = client.state;
  // New 163 s track in play_state; now_playing still carries the old 240 s track's progress.
  s.playState = { state: 'play', position: 10, metadata: { duration: 163 } };
  s.positionUpdatedAt = t0;
  s.nowPlaying = { display: { progress: { position: 200, duration: 240 } } };
  s.nowPlayingUpdatedAt = t0 + 500;
  assert.equal(client.livePosition(t0 + 5000), 15);
  // Everything has run well past the end: hide the position instead of pinning it at the end.
  assert.equal(client.livePosition(t0 + 400_000), undefined);
  // Fresh progress for the right track wins over an older play_state position.
  s.nowPlaying = { display: { progress: { position: 60, duration: 163 } } };
  s.nowPlayingUpdatedAt = t0 + 400_000;
  assert.equal(client.livePosition(t0 + 402_000), 62);
});
