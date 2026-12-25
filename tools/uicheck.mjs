// The browser checks in one go (npm run check:ui): starts a dev server of its own, runs touchcheck on both phone sizes,
// viewportcheck and flowcheck against it one after the other, and stops it. Fails if any of them does.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
// (its own dependency cache, so a dev server already running is left alone; no reloads: a file saved meanwhile would
// restart the page under a check)
const server = await createServer({ root: `${root}packages/client`, cacheDir: `${root}.cache/vite-uicheck`, logLevel: 'warn', server: { host: '127.0.0.1', port: 5199, hmr: false, watch: null } });
await server.listen();
const url = `--url=${server.resolvedUrls.local[0]}`;

const failed = [];
for (const args of [['touchcheck', '--vp=m844'], ['touchcheck', '--vp=m667'], ['viewportcheck'], ['flowcheck']]) {
  const name = args.join(' ');
  console.log(`\n== ${name}`);
  const code = await new Promise((done) => spawn(process.execPath, [`${root}tools/${args[0]}.mjs`, url, ...args.slice(1)], { stdio: 'inherit' }).on('exit', done));
  if (code !== 0) failed.push(name);
}
await server.close();
console.log(failed.length ? `\nUI checks failed: ${failed.join(', ')}` : '\nall UI checks passed');
process.exit(failed.length ? 1 : 0);
