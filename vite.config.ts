import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    publicDir: 'public',
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (
              id.includes('/node_modules/react/') ||
              id.includes('\\node_modules\\react\\') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('\\node_modules\\react-dom\\') ||
              id.includes('/node_modules/scheduler/') ||
              id.includes('\\node_modules\\scheduler\\') ||
              id.includes('/node_modules/react-router') ||
              id.includes('\\node_modules\\react-router')
            ) {
              return 'vendor';
            }
            if (id.includes('react-helmet-async')) return 'helmet';
            if (id.includes('lucide-react') || id.includes('motion') || id.includes('framer-motion')) {
              return 'ui';
            }
          },
        },
      },
    },
  };
});