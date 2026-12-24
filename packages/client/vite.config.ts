import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/** The direct-play handshake (public/p2p.php) for the dev server, in memory: the same operations and key rules. */
function p2pDev(): Plugin {
  const offers = new Map<string, { gid: string; sdp: string }>();
  const answers = new Map<string, string>();
  const owners = new Map<string, { key: string; at: number }>();
  const owner = (code: string) => {
    const o = owners.get(code);
    return o && Date.now() - o.at < 12000 ? o.key : '';
  };
  return {
    name: 'p2p-dev',
    configureServer(server) {
      server.middlewares.use('/p2p.php', (req, res) => {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const send = (v: unknown) => {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(v));
          };
          const i = JSON.parse(body || '{}') as { op: string; code: string; gid?: string; sdp?: string; key?: string };
          const fail = (status: number) => {
            res.statusCode = status;
            send({ error: status });
          };
          if (i.op === 'probe') return send({ host: owner(i.code) !== '' });
          if (i.op === 'offer') {
            if (!owner(i.code)) return fail(404);
            offers.set(i.code, { gid: i.gid!, sdp: i.sdp! });
          }
          if (i.op === 'poll-offer') {
            const own = owner(i.code);
            if (own && own !== i.key) return fail(403);
            owners.set(i.code, { key: i.key!, at: Date.now() });
            const o = offers.get(i.code);
            offers.delete(i.code);
            return send(o ?? { ok: true });
          }
          if (i.op === 'answer') {
            if (owner(i.code) !== i.key) return fail(403);
            answers.set(`${i.code}.${i.gid}`, i.sdp!);
          }
          if (i.op === 'poll-answer') {
            const k = `${i.code}.${i.gid}`;
            const a = answers.get(k);
            answers.delete(k);
            return send(a ? { sdp: a } : { ok: true });
          }
          send({ ok: true });
        });
      });
    },
  };
}

/** The big pictures a match loads for itself, and their content revisions (src/render/artUrl.ts). */
const ART = new URL('./public/assets/art/', import.meta.url);
const MATCH_ART = /^((wall|floor|p|pillar)-[a-z]+|cut-\d+)\.(jpg|png)$/;
const artRevs = Object.fromEntries(
  readdirSync(ART)
    .filter((f) => MATCH_ART.test(f))
    .map((f) => [f, createHash('sha1').update(readFileSync(new URL(f, ART))).digest('hex').slice(0, 10)]),
);

export default defineConfig({
  define: { __ART_REVS__: JSON.stringify(artRevs) },
  // relative paths: the same build runs at games.matsolutions.gy/bladerift/ and at the root of a LAN host
  base: './',
  server: { port: 5173, host: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000, assetsInlineLimit: 0 },
  plugins: [
    p2pDev(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png'],
      manifest: {
        name: 'Bladerift',
        short_name: 'Bladerift',
        description: 'One-on-one medieval duels: online, on one device, or against a bot.',
        id: './',
        theme_color: '#0d0a14',
        background_color: '#0d0a14',
        display: 'fullscreen',
        display_override: ['fullscreen', 'standalone'],
        orientation: 'landscape',
        start_url: './',
        scope: './',
        categories: ['games', 'entertainment'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,jpg,webp,woff2,json}'],
        // fighter sprite atlases (~1 MB each), the cut-in busts and every arena but the hall are not precached: they
        // download when a match needs them and stay cached (their URLs carry the content's revision). A duel in the hall
        // works offline from the first visit.
        // (the Christmas theme is not either: only a page opened in its season asks for it, see src/season)
        globIgnores: [
          '**/assets/characters/**',
          '**/assets/xmas-*',
          ...Object.keys(artRevs).filter((f) => !f.includes('-hall.')).map((f) => `**/assets/art/${f}`),
        ],
        ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^r$/],
        // the first visit's page is served by the worker as soon as it is ready, so what it plays with is kept too
        clientsClaim: true,
        runtimeCaching: [
          {
            urlPattern: /\/assets\/xmas-[^/]+\.(js|css)$/,
            handler: 'CacheFirst',
            options: { cacheName: 'bladerift-season', expiration: { maxEntries: 4 } },
          },
          {
            urlPattern: /\/assets\/characters\//,
            handler: 'CacheFirst',
            options: { cacheName: 'bladerift-fighters', expiration: { maxEntries: 40 } },
          },
          {
            urlPattern: /\/assets\/art\/(wall|floor|p|pillar|cut)-/,
            handler: 'CacheFirst',
            options: { cacheName: 'bladerift-art', expiration: { maxEntries: 60 } },
          },
          // the audio manifest names the files and their gains: it is always asked for fresh (it is precached too, and a
          // release updates it through the precache), and the sounds it names are cached once played
          {
            urlPattern: /\/assets\/audio\/manifest\.json$/,
            handler: 'NetworkFirst',
            options: { cacheName: 'bladerift-audio-manifest', networkTimeoutSeconds: 4, expiration: { maxEntries: 2 } },
          },
          // music and sound effects (mp3, not precached: they are large): cached on first play, so they work offline after
          // one listen; 120 files and 60 days at most
          {
            urlPattern: /\/assets\/audio\/.+\.mp3$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'bladerift-audio',
              rangeRequests: true,
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 120, maxAgeSeconds: 60 * 24 * 60 * 60 },
            },
          },
        ],
        // Only Vite's content-hashed bundles skip revisioning; generated art (assets/gen) is unhashed and
        // must get a precache revision so a new release never pairs new code with stale atlases.
        dontCacheBustURLsMatching: /-[A-Za-z0-9_-]{8}\.(js|css|woff2?)$/,
        // Generated art is precached only under its content-hashed names (see tools/build-art.mjs).
        manifestTransforms: [
          async (entries) => ({
            manifest: entries.filter((e) => !/^assets\/gen\/.+(?<!\.[0-9a-f]{10})\.(png|json)$/.test(e.url) || e.url.endsWith('manifest.json')),
            warnings: [],
          }),
        ],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api/, /^\/ws/],
      },
    }),
  ],
});
