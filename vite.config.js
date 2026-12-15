import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { copyFileSync, existsSync } from 'node:fs';

function copyRootStaticAssets() {
  return {
    name: 'copy-root-static-assets',
    closeBundle() {
      for (const file of ['pda.json', 'confidentialite.html', 'CNAME']) {
        const src = path.resolve(process.cwd(), file);
        const dest = path.resolve(process.cwd(), 'dist', file);
        if (existsSync(src)) copyFileSync(src, dest);
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), copyRootStaticAssets()],
  resolve: {
    alias: {
      '@': path.resolve(process.cwd(), './src'),
    },
  },
  server: {
    port: 3000,
    strictPort: true,
  },
});
