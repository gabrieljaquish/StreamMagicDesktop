import { createMockStreamer } from './mock.js';
import { createMockUpnp, usbLibrary } from './upnp.js';

// The streamer's own UPnP player (with a "USB drive" library) and a NAS on the network,
// so global search has something to find. Add the NAS in Settings with its address.
const usb = createMockUpnp({ name: 'Mock Hi-Fi', udn: 'mock-udn', search: false, renderer: true, library: usbLibrary() });
await usb.listen(Number(process.env.UPNP_PORT ?? 8050), process.env.HOST ?? '127.0.0.1');
const nas = createMockUpnp({ name: 'Mock NAS' });
await nas.listen(Number(process.env.NAS_PORT ?? 9790), process.env.HOST ?? '127.0.0.1');

const port = Number(process.env.PORT ?? 8080);
const m = createMockStreamer({ upnpDescriptionUrl: usb.descriptionUrl });
await m.listen(port, process.env.HOST ?? '127.0.0.1');
console.log(`Mock StreamMagic device on http://127.0.0.1:${port}  (ws://127.0.0.1:${port}/smoip)`);
console.log(`  its UPnP player + USB library: ${usb.descriptionUrl}`);
console.log(`  mock NAS (add in Settings > Search sources): ${nas.descriptionUrl}`);
