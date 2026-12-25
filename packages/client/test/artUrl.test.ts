import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARENAS } from '@bladerift/shared';
import config from '../vite.config';

const revs = JSON.parse(String(config.define!.__ART_REVS__)) as Record<string, string>;
const file = (name: string) => fileURLToPath(new URL(`../public/assets/art/${name}`, import.meta.url));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('the revisions in the art urls', () => {
  // a kept copy is never asked for again: a picture without its revision would stay the old one for good
  it("every arena picture is asked for by its content's revision", async () => {
    vi.stubGlobal('__ART_REVS__', revs);
    const { arenaFiles } = await import('../src/render/arenaArt');
    for (const [key, url] of ARENAS.flatMap((a) => arenaFiles(a.theme))) {
      const [, name, rev] = /^assets\/art\/(.+)\?r=(.+)$/.exec(url) ?? [];
      expect(name, `${key} has no revision (vite.config.ts, MATCH_ART)`).toBeTruthy();
      expect(rev, name).toBe(createHash('sha1').update(readFileSync(file(name))).digest('hex').slice(0, 10));
    }
  });

  it('so is every cut-in, and the small arena cards are not', () => {
    const names = Object.keys(revs);
    expect(names.filter((f) => f.startsWith('cut-'))).toHaveLength(14);
    expect(names.filter((f) => f.endsWith('-s.jpg'))).toEqual([]);
  });

  it('a picture without a revision keeps its plain url', async () => {
    vi.stubGlobal('__ART_REVS__', revs);
    const { art } = await import('../src/render/artUrl');
    expect(art('h-00.jpg')).toBe('assets/art/h-00.jpg');
  });
});
