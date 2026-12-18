import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createMockStreamer } from '@streamsorcerer/mock-streamer/mock.js';
import { createRelay, isAllowedHost } from '../relay.js';

test('host allow-list', () => {
  for (const h of ['10.0.20.12', '192.168.1.5:80', '172.16.0.1', 'cxn100.local', 'localhost:8080']) assert.ok(isAllowedHost(h), h);
  for (const h of ['8.8.8.8', 'example.com', '172.32.0.1']) assert.ok(!isAllowedHost(h), h);
});

test('relays messages to the device and back', async () => {
  const mock = createMockStreamer();
  const mport = await mock.listen();
  const relay = createRelay({ log: () => {} });
  const rport = await relay.listen(0);
  const ws = new WebSocket(`ws://127.0.0.1:${rport}/smoip?host=127.0.0.1:${mport}`);
  try {
    const msg = await new Promise((resolve, reject) => {
      ws.on('open', () => ws.send(JSON.stringify({ path: '/system/info', params: {} })));
      ws.on('message', (d) => resolve(JSON.parse(String(d))));
      ws.on('error', reject);
    });
    assert.equal(msg.params.data.model, 'CXN100 SE');
  } finally {
    ws.close(); await relay.close(); await mock.close();
  }
});

test('refuses public hosts', async () => {
  const relay = createRelay({ log: () => {} });
  const rport = await relay.listen(0);
  const ws = new WebSocket(`ws://127.0.0.1:${rport}/smoip?host=example.com`);
  await new Promise((r) => ws.on('error', r));
  await relay.close();
});

test('discover endpoint returns streamers', async () => {
  const relay = createRelay({ log: () => {}, discover: async () => [{ host: '10.0.0.5', name: 'Hi-Fi', model: 'CXN100 SE' }] });
  const port = await relay.listen(0);
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/discover`);
    assert.deepEqual(await r.json(), [{ host: '10.0.0.5', name: 'Hi-Fi', model: 'CXN100 SE' }]);
  } finally { await relay.close(); }
});

test('search API: fetch is limited to the LAN and the radio directory', async () => {
  const { isAllowedFetch } = await import('../search.js');
  for (const u of ['http://10.0.20.12:8050/x/description.xml', 'http://nas.local:9790/cd', 'https://de2.api.radio-browser.info/json/stations/search?name=x'])
    assert.ok(isAllowedFetch(u), u);
  for (const u of ['https://10.0.20.12/', 'http://example.com/', 'https://evil.com/?x=.api.radio-browser.info', 'file:///etc/passwd', 'http://user:pw@10.0.0.1/', 'https://de2.api.radio-browser.info:8443/'])
    assert.ok(!isAllowedFetch(u), u);
});

test('search API: relays SOAP to a LAN media server', async () => {
  const { createMockUpnp } = await import('@streamsorcerer/mock-streamer/upnp.js');
  const nas = createMockUpnp(); await nas.listen();
  const relay = createRelay({ log: () => {}, searchApi: { discover: async ({ host }) => [`found:${host ?? 'multicast'}`] } });
  const rport = await relay.listen(0);
  try {
    const r = await (await fetch(`http://127.0.0.1:${rport}/api/fetch`, { method: 'POST', body: JSON.stringify({
      url: nas.descriptionUrl.replace('/description.xml', '/cd'), method: 'POST',
      headers: { 'Content-Type': 'text/xml', SOAPAction: '"urn:schemas-upnp-org:service:ContentDirectory:1#GetSearchCapabilities"' }, body: '<x/>',
    }) })).json();
    assert.equal(r.status, 200);
    assert.match(r.text, /SearchCaps>dc:title/);
    const blocked = await fetch(`http://127.0.0.1:${rport}/api/fetch`, { method: 'POST', body: JSON.stringify({ url: 'http://example.com/' }) });
    assert.equal(blocked.status, 403);
    assert.deepEqual(await (await fetch(`http://127.0.0.1:${rport}/api/media-servers?host=10.0.20.5`)).json(), ['found:10.0.20.5']);
  } finally { await relay.close(); await nas.close(); }
});
