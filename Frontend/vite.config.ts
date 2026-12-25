import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const file = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const staticAssets = [
  '/catalog/inter.woff2', '/catalog/cascadia-mono.ttf', '/manifest.webmanifest',
  '/icons/icon-192.png', '/icons/icon-512.png'
];

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'brink-catalog-worker',
    generateBundle(_options, bundle) {
      const assets = ['/', '/index.html', ...staticAssets, ...Object.keys(bundle)
        .filter(name => name.startsWith('assets/')).map(name => '/' + name)];
      const rev = createHash('sha256').update(JSON.stringify(assets))
        .update(String(bundle['index.html'] && 'source' in bundle['index.html'] ? bundle['index.html'].source : '')).digest('hex').slice(0, 16);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `
const cacheName = 'brink-warehouse-catalog-react-${rev}';
const paths = ${JSON.stringify(assets)};
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(paths)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('brink-warehouse-catalog-') && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !paths.includes(url.pathname)) return;
  event.respondWith(fetch(event.request).catch(async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(url.pathname) ?? Response.error();
  }));
});
` });
    }
  }],
  resolve: { alias: { '@': file('./src') } },
  publicDir: process.env.BRINK_PUBLIC_DIR || file('../wwwroot'),
  server: {
    proxy: Object.fromEntries(['/api', '/product-images'].map(path => [
      path, process.env.BRINK_API_URL || 'http://localhost:5180'
    ]))
  },
  build: {
    copyPublicDir: false,
    rollupOptions: { input: { catalog: file('./index.html'), supervisor: file('./supervisor.html') } }
  }
});
