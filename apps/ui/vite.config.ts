import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const version = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

// In browser dev mode, /smoip is proxied to the relay (npm run relay), which forwards to the device.
const relay = process.env.SMD_RELAY ?? 'http://127.0.0.1:8787';

export default defineConfig({
  plugins: [react()],
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(version) },
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/smoip': { target: relay, ws: true }, '/api': { target: relay }, '/config.json': { target: relay } },
  },
  build: { outDir: 'dist', target: 'es2021' },
});
