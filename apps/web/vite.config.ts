import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Fail instead of drifting to 5174: WEB_ORIGIN in .env pins the post-login
    // redirect to 5173, so a silent port change breaks the Discord callback.
    strictPort: true,
    // Proxying keeps the SPA and the API on one origin in dev, so the session
    // cookie behaves exactly like it does in production behind Caddy.
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: false,
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
