import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In browser dev mode, /smoip is proxied to the relay (npm run relay), which forwards to the device.
const relay = process.env.SMD_RELAY ?? 'http://127.0.0.1:8787';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/smoip': { target: relay, ws: true } },
  },
  build: { outDir: 'dist', target: 'es2021' },
});
