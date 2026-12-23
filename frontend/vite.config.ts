import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The FastAPI server rejects state-changing requests whose Origin differs from its own address,
// so the dev proxy rewrites Origin to the backend it forwards to.
const backend = process.env.LABEL_API ?? 'http://127.0.0.1:8088';
const proxy = {
  target: backend,
  changeOrigin: true,
  configure: (server: { on: (event: 'proxyReq', handler: (request: { setHeader: (name: string, value: string) => void; getHeader: (name: string) => unknown }) => void) => void }) => {
    server.on('proxyReq', request => {
      if (request.getHeader('origin')) request.setHeader('origin', backend);
    });
  },
};

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    proxy: { '/api': proxy, '/DemoHangul.woff2': proxy, '/FONT-LICENSE.txt': proxy },
  },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: true },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
