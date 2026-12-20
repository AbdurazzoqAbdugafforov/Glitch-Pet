import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // ADMIN_BASE=/admin/ when the API serves the console under /admin (Dockerfile.render).
  base: process.env.ADMIN_BASE || '/',
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      '/v1': 'http://localhost:4000',
      '/health': 'http://localhost:4000',
    },
  },
});
