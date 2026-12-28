import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Only in the built page: the development server needs inline scripts. */
const contentPolicy: Plugin = {
  name: 'content-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content:
          "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src https:; base-uri 'none'; form-action 'none'",
      },
      injectTo: 'head-prepend',
    },
  ],
};

export default defineConfig({
  plugins: [react(), contentPolicy],
  // The page and the API share one origin, here and when hosted, so the API needs no CORS.
  server: { port: 5180, strictPort: true, proxy: { '/v1': 'http://localhost:3000' } },
});
