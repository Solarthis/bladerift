/**
 * The one place hero sprite atlases are downloaded (assets/characters/<id>/atlas.json + atlas.png, made by
 * tools/sprites/process.py). The title face-off, the hero select preview and the match all share each download.
 *
 * The URLs carry the atlas's content revision (atlasRevs.json, written by tools/sprites/revs.py), not the release, so a new
 * release leaves every unchanged hero cached: only changed art downloads again. A failed download is retried, and a hero
 * whose download keeps failing is tried again later instead of being written off for the session.
 */
import type { SpriteAtlasMeta } from './spriteAnim';
import REVS from './atlasRevs.json';

/** Atlas folder per hero id (the same names as the art sources in art/characters/). */
export const SPRITE_IDS = [
  'h00-leon', 'h01-kharon', 'h02-aurelion', 'h03-nyx', 'h04-verdan', 'h05-lumi', 'h06-quill',
  'h07-hollowmask', 'h08-sable', 'h09-gorvax', 'h10-gray', 'h11-ignis', 'h12-thornmaw', 'h13-aegis',
];

export type HeroAtlas = { meta: SpriteAtlasMeta; img: HTMLImageElement };

const revs = REVS as Record<string, string>;
const done = new Map<number, HeroAtlas>();
const busy = new Map<number, Promise<HeroAtlas | null>>();
/** When a hero's last attempt failed (a later ask tries again after a pause). */
const failedAt = new Map<number, number>();
const RETRY_AFTER_MS = 6000;
/** Heroes whose atlas this page has downloaded. */
const here = new Set<string>();

const url = (id: string, file: string) => `assets/characters/${id}/${file}?r=${revs[id] ?? String(import.meta.env.VITE_RELEASE ?? 'dev')}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchOnce(id: string): Promise<HeroAtlas> {
  const r = await fetch(url(id, 'atlas.json'));
  if (!r.ok || !r.headers.get('content-type')?.includes('json')) throw new Error(`atlas.json ${r.status}`);
  const meta = (await r.json()) as SpriteAtlasMeta;
  const img = new Image();
  img.decoding = 'async';
  img.src = url(id, 'atlas.png');
  await img.decode();
  if (!img.naturalWidth) throw new Error('atlas.png empty');
  here.add(id);
  return { meta, img };
}

/** The hero's atlas, already decoded (null: the hero has no sprites, or its download failed just now). */
export function heroAtlas(hero: number): Promise<HeroAtlas | null> {
  const ready = done.get(hero);
  if (ready) {
    // (asked for again: the last to be dropped)
    done.delete(hero);
    done.set(hero, ready);
    return Promise.resolve(ready);
  }
  const running = busy.get(hero);
  if (running) return running;
  const id = SPRITE_IDS[hero];
  if (!id || !revs[id]) return Promise.resolve(null);
  if (performance.now() - (failedAt.get(hero) ?? -1e9) < RETRY_AFTER_MS) return Promise.resolve(null);
  const p = (async () => {
    // a phone on a weak connection drops a request now and then: try a few times before giving up for a while
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const a = await fetchOnce(id);
        done.set(hero, a);
        failedAt.delete(hero);
        // only the last three stay decoded here (each is ~12 MB of pixels; the match's own textures keep theirs)
        while (done.size > 3) done.delete(done.keys().next().value!);
        return a;
      } catch {
        if (!navigator.onLine) break;
        await wait(500 * 2 ** attempt);
      }
    }
    failedAt.set(hero, performance.now());
    return null;
  })();
  busy.set(hero, p);
  void p.finally(() => busy.delete(hero));
  return p;
}

/** The hero has sprites at all (its atlas may still be downloading). */
export const hasAtlas = (hero: number) => !!revs[SPRITE_IDS[hero] ?? ''];

/** Already downloaded and decoded (sync). */
export const atlasReady = (hero: number) => done.get(hero) ?? null;

/** The last download failed (the next ask tries again). */
export const atlasFailed = (hero: number) => failedAt.has(hero);

/** Still downloading (this hero, or any). */
export const atlasLoading = (hero?: number) => (hero === undefined ? busy.size > 0 : busy.has(hero));

/** The heroes who need no new download: fetched (or on their way) for this page, or kept by the service worker from a visit. */
export async function heroesOnDevice(): Promise<number[]> {
  const kept = new Set<string>();
  try {
    if (await caches.has('bladerift-fighters')) for (const q of await (await caches.open('bladerift-fighters')).keys()) kept.add(q.url);
  } catch {
    // (no Cache Storage here: only what this page fetched)
  }
  return SPRITE_IDS.flatMap((id, h) => (here.has(id) || busy.has(h) || kept.has(new URL(url(id, 'atlas.png'), document.baseURI).href) ? [h] : []));
}

/** A connection that is paid for by the megabyte or too slow to share (Safari does not say: it counts as neither). */
function dearConnection() {
  const c = (navigator as unknown as { connection?: { saveData?: boolean; type?: string; effectiveType?: string } }).connection;
  return !!c && (!!c.saveData || c.type === 'cellular' || /2g|3g/.test(c.effectiveType ?? ''));
}

/**
 * Brings every hero's atlas and the files in `more` onto the device in the background, one at a time and never during a
 * match, starting with `first`, so hero select and later matches find them there. Only the bytes: decoding all fourteen
 * would hold ~150 MB of pixels on a phone. It is some 20 MB, so the title asks for it only once a match has been finished on
 * this device. False: not on this connection.
 */
export function warmDevice(first: number[], more: string[]): boolean {
  if (dearConnection()) return false;
  void (async () => {
    const have = new Set(await heroesOnDevice());
    const order = [...new Set([...first, ...SPRITE_IDS.keys()])].filter((h) => !have.has(h) && revs[SPRITE_IDS[h]]);
    const files = [...order.flatMap((h) => ['atlas.json', 'atlas.png'].map((f) => ({ id: SPRITE_IDS[h], url: url(SPRITE_IDS[h], f) }))), ...more.map((u) => ({ id: '', url: u }))];
    for (const f of files) {
      while (document.body.dataset.screen === 'game') await wait(2000);
      try {
        const r = await fetch(f.url, { priority: 'low' } as RequestInit);
        await r.arrayBuffer();
        if (r.ok && f.url.includes('atlas.png')) here.add(f.id);
      } catch {
        // (what fails here simply downloads when it is played)
      }
    }
  })();
  return true;
}
