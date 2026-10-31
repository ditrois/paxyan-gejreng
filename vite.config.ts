import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { staticRelease, securityHeaders } from './scripts/static-assets.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), staticRelease()],
  worker: { format: 'es' },
  server: { host: '0.0.0.0' },
  preview: { headers: securityHeaders },
  build: { license: { fileName: 'licenses/BUNDLED.md' } },
});
