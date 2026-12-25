import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ARENAS } from '@bladerift/shared';
import { arenaFiles, queueArena, releaseArenas } from '../src/render/arenaArt';

/** A scene's loader and textures, as far as queueArena uses them. */
function scene(have: string[] = []) {
  const queued: string[] = [];
  const on = new Map<string, Set<(f: { key: string }) => void>>();
  const load = {
    image: (key: string) => queued.push(key),
    on: (e: string, fn: (f: { key: string }) => void) => (on.get(e) ?? on.set(e, new Set()).get(e)!).add(fn),
    once: () => {},
    off: (e: string, fn: (f: { key: string }) => void) => on.get(e)?.delete(fn),
  };
  const fail = (key: string) => [...(on.get('loaderror') ?? [])].forEach((fn) => fn({ key }));
  return { s: { textures: { exists: (k: string) => have.includes(k) }, load } as never, queued, fail };
}

describe('arena art', () => {
  it('every arena has its files', () => {
    for (const a of ARENAS)
      for (const url of [...arenaFiles(a.theme).map((f) => f[1]), `assets/art/wall-${a.theme}-s.jpg`]) expect(existsSync(fileURLToPath(new URL(`../public/${url.split('?')[0]}`, import.meta.url))), url).toBe(true);
  });

  it('a match loads its own arena only, and only what is missing', () => {
    const { s, queued } = scene(['wall-bridge']);
    queueArena(s, 'bridge');
    expect(queued).toEqual(['floor-bridge', 'p-bridge']);
  });

  it("a file that fails brings the hall's art, once", () => {
    const { s, queued, fail } = scene();
    queueArena(s, 'grove');
    fail('s-bomb');
    expect(queued).toHaveLength(3);
    fail('wall-grove');
    fail('floor-grove');
    expect(queued.slice(3)).toEqual(['wall-hall', 'floor-hall', 'p-hall', 'pillar-hall']);
  });

  it('between matches only the next arena keeps its textures', () => {
    const keys = ['wall-hall', 'floor-hall', 'p-hall', 'pillar-hall', 'wall-hall-x', 'wall-crypt', 'p-crypt', 'floor-crypt-x', 'hero-sprites-3', 'arena-plain', 's-bomb'];
    const gone: string[] = [];
    releaseArenas({ getTextureKeys: () => keys, remove: (k: string) => gone.push(k) } as never, 'crypt');
    expect(gone).toEqual(['wall-hall', 'floor-hall', 'p-hall', 'pillar-hall', 'wall-hall-x']);
  });
});
