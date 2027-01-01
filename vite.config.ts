import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages serves project sites from /<repository-name>/. Vercel and
// local development continue to use the domain root.
export default defineConfig({
  base: process.env.GITHUB_PAGES === 'true' ? '/LexiFlow-English-Learning/' : '/',
  plugins: [react()],
  // Dev server only: allow the sandbox preview host (a subdomain of e2b.app).
  server: { allowedHosts: ['.e2b.app'] },
});
