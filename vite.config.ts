import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { Plugin } from 'vite';
import { normalizeBlessings, runBlessingsApi, type BlessingStore, type GiftBlessing } from './blessings.ts';

function sharedBlessings(): Plugin {
  const file = path.resolve(__dirname, 'data/shared-blessings.json');
  let pending = Promise.resolve();

  async function read(): Promise<GiftBlessing[]> {
    try {
      const entries = JSON.parse(await fs.readFile(file, 'utf8'));
      if (!Array.isArray(entries)) throw new Error('Invalid blessings file');
      return normalizeBlessings(entries);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return normalizeBlessings([]);
      throw error;
    }
  }

  const store: BlessingStore = {
    read,
    claim(blessing) {
      const claim = pending.then(async () => {
        const entries = await read();
        if (entries.some(({ slot }) => slot === blessing.slot)) return false;

        await fs.mkdir(path.dirname(file), { recursive: true });
        const temporary = file + '.' + randomUUID() + '.tmp';
        try {
          const next = normalizeBlessings([...entries, blessing]);
          await fs.writeFile(temporary, JSON.stringify(next, null, 2) + '\n', 'utf8');
          await fs.rename(temporary, file);
        } finally {
          await fs.rm(temporary, { force: true });
        }
        return true;
      });
      pending = claim.then(() => undefined, () => undefined);
      return claim;
    },
  };

  return {
    name: 'shared-blessings',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split('?')[0] !== '/api/blessings') return next();
        const result = await runBlessingsApi(req.method, async () => {
          let body = '';
          let tooLarge = false;
          req.setEncoding('utf8');
          for await (const chunk of req) {
            if (tooLarge) continue;
            body += chunk;
            tooLarge = body.length > 8192;
          }
          if (tooLarge) throw new Error('祝福内容过长。');
          return JSON.parse(body);
        }, store, 'shared');
        res.statusCode = result.status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        if (result.status === 405) res.setHeader('Allow', 'GET, POST');
        res.end(JSON.stringify(result.body));
      });
    },
  };
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      base: '/',
      server: {
        port: 3010,
        host: '0.0.0.0',
      },
      build: {
        outDir: 'dist',
        assetsDir: 'assets',
        sourcemap: false,
        minify: 'esbuild',
        rollupOptions: {
          output: {
            manualChunks: {
              'react-vendor': ['react', 'react-dom'],
              'three-vendor': ['three', '@react-three/fiber', '@react-three/drei'],
              'postprocessing-vendor': ['@react-three/postprocessing', 'postprocessing'],
            }
          }
        }
      },
      plugins: [react(), sharedBlessings()],
      define: {
        'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
        'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY)
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
