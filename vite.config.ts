import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

function inlineStylesheet(): Plugin {
  return {
    name: 'inline-stylesheet',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return html;
        let output = html;
        for (const [fileName, item] of Object.entries(bundle)) {
          if (item.type !== 'asset' || !fileName.endsWith('.css')) continue;
          if (!output.includes(fileName)) continue;
          const source = typeof item.source === 'string'
            ? item.source
            : Buffer.from(item.source).toString('utf8');
          const escapedFileName = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const linkPattern = new RegExp(`\\s*<link[^>]*href="[^"]*${escapedFileName}"[^>]*>`, 'g');
          output = output.replace(linkPattern, '');
          output = output.replace('</head>', `    <style>${source}</style>\n  </head>`);
          delete bundle[fileName];
        }
        return output;
      },
    },
  };
}

export default defineConfig(({ command }) => {
  return {
    plugins: [react(), tailwindcss(), inlineStylesheet()],
    esbuild: command === 'build' ? { drop: ['console', 'debugger'] } : undefined,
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
          },
        },
      },
    },
  };
});