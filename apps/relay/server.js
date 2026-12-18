import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRelay } from './relay.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const staticDir = process.env.SMD_STATIC ?? path.join(here, '../ui/dist');
const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';
const relay = createRelay({
  staticDir,
  device: process.env.SMD_DEVICE || undefined,
  allowedHosts: (process.env.SMD_ALLOWED_HOSTS ?? '').split(',').filter(Boolean),
});
await relay.listen(port, host);
console.log(`StreamMagic relay on http://${host}:${port}${process.env.SMD_DEVICE ? ` -> ${process.env.SMD_DEVICE}` : ''}`);
