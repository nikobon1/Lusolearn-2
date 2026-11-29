import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { VitePWA } from 'vite-plugin-pwa';

type ReqBody = {
  model?: string;
  contents?: unknown;
  config?: unknown;
};

const readInlineData = (response: any): { mimeType?: string; data: string } | null => {
  const candidates = response?.candidates;
  if (!Array.isArray(candidates)) return null;

  for (const candidate of candidates) {
    const parts = candidate?.content?.parts;
    if (!Array.isArray(parts)) continue;
    for (const part of parts) {
      if (part?.inlineData?.data) {
        return {
          mimeType: part.inlineData.mimeType,
          data: part.inlineData.data,
        };
      }
    }
  }

  return null;
};

const localGeminiProxy = (apiKey: string): Plugin => ({
  name: 'local-gemini-proxy',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/api/gemini', async (req, res, next) => {
      if (!req.url || req.url !== '/' && req.url !== '') return next();

      res.setHeader('Content-Type', 'application/json; charset=utf-8');

      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end(JSON.stringify({ error: 'Method not allowed' }));
        return;
      }

      if (!apiKey) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: '[server] Missing GEMINI_API_KEY' }));
        return;
      }

      try {
        const rawBody = await new Promise<string>((resolve, reject) => {
          let data = '';
          req.on('data', chunk => { data += chunk; });
          req.on('end', () => resolve(data));
          req.on('error', reject);
        });

        const body: ReqBody = rawBody ? JSON.parse(rawBody) : {};
        if (!body?.model || !body?.contents) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'Invalid request body: model and contents are required' }));
          return;
        }

        const ai = new GoogleGenAI({ apiKey });
        const response = await ai.models.generateContent({
          model: body.model,
          contents: body.contents as any,
          config: body.config as any,
        });

        const inlineData = readInlineData(response);
        res.statusCode = 200;
        res.end(JSON.stringify({
          text: response.text ?? null,
          inlineData,
        }));
      } catch (error: any) {
        const status = error?.status || 500;
        const message = error?.message || 'Gemini proxy request failed';
        res.statusCode = status;
        res.end(JSON.stringify({ error: message }));
      }
    });
  },
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');

  // Gemini key is used only by the local dev proxy (server side); never inject secrets into the client bundle
  const geminiKey = env.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '';

  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    plugins: [react(), tailwindcss(), localGeminiProxy(geminiKey), VitePWA({
      // The app asks before updating — a silent reload could interrupt a study session
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon-64.png'],
      manifest: {
        id: '/',
        name: 'LusoLearn — европейский португальский',
        short_name: 'LusoLearn',
        description: 'Карточки, истории и диалоги для европейского португальского',
        lang: 'ru',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f8fafc',
        theme_color: '#059669',
        categories: ['education'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Учить', short_name: 'Учить', url: '/?view=study', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Создать карточку', short_name: 'Создать', url: '/?view=create', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,woff2,json}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
            handler: 'CacheFirst',
            options: { cacheName: 'google-fonts', expiration: { maxEntries: 20, maxAgeSeconds: 365 * 24 * 3600 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            // Card pictures and audio in Supabase Storage never change once uploaded
            urlPattern: ({ url }) => url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/storage/v1/object/public/'),
            handler: 'CacheFirst',
            options: { cacheName: 'media', expiration: { maxEntries: 1500, maxAgeSeconds: 180 * 24 * 3600 }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
    })],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom'],
            supabase: ['@supabase/supabase-js'],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    }
  };
});
