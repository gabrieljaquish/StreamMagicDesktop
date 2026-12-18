import { createMockStreamer } from './mock.js';
const port = Number(process.env.PORT ?? 8080);
const m = createMockStreamer();
await m.listen(port, process.env.HOST ?? '127.0.0.1');
console.log(`Mock StreamMagic device on http://127.0.0.1:${port}  (ws://127.0.0.1:${port}/smoip)`);
