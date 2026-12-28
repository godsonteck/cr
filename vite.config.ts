import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import JavaScriptObfuscator from 'javascript-obfuscator';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

const SKIP_OBFUSCATE_CHUNKS = new Set(['vendor', 'helmet', 'ui']);

function obfuscateAppChunks(): Plugin {
  return {
    name: 'obfuscate-app-chunks',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk' || !item.fileName.endsWith('.js')) continue;
        if (SKIP_OBFUSCATE_CHUNKS.has(item.name)) continue;
        if (
          item.moduleIds.length > 0 &&
          item.moduleIds.every((id) => id.includes('node_modules'))
        ) {
          continue;
        }

        const result = JavaScriptObfuscator.obfuscate(item.code, {
          compact: true,
          identifierNamesGenerator: 'hexadecimal',
          ignoreImports: true,
          renameGlobals: false,
          selfDefending: false,
          simplify: true,
          sourceMap: false,
          splitStrings: false,
          stringArray: true,
          stringArrayEncoding: ['base64'],
          stringArrayRotate: true,
          stringArrayShuffle: true,
          stringArrayThreshold: 0.75,
          target: 'browser',
          transformObjectKeys: false,
          unicodeEscapeSequence: false,
          disableConsoleOutput: false,
          debugProtection: false,
          deadCodeInjection: false,
          controlFlowFlattening: false,
          numbersToExpressions: false,
        });

        item.code = result.getObfuscatedCode();
      }
    },
  };
}

export default defineConfig(({ command }) => {
  return {
    plugins: [react(), tailwindcss(), obfuscateAppChunks()],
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
            if (id.includes('lucide-react') || id.includes('motion') || id.includes('framer-motion')) {
              return 'ui';
            }
          },
        },
      },
    },
  };
});