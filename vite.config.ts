import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const isStandalone = process.env.SPIRE_STANDALONE === '1';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    assetsInlineLimit: 8192,
    sourcemap: false,
    rollupOptions: isStandalone
      ? {
          output: {
            inlineDynamicImports: true,
          },
        }
      : {
          output: {
            manualChunks: {
              'codex-data': ['./src/data/codex-snapshot.json'],
              'react-vendor': ['react', 'react-dom', 'lucide-react'],
            },
          },
        },
  },
});
