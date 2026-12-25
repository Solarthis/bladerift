import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { arenaSeason, dress, festive, forced, inSeason, loadSeason, seasonOpen } from '../src/season/season';
import { dressed } from '../src/season/xmasArena';
import { prefs, setPref } from '../src/ui/prefs';

const at = (y: number, m: number, d: number, h = 12, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s);

const theme = vi.hoisted(() => ({ loads: 0, on: [] as string[], off: 0 }));
vi.mock('../src/season/xmas', () => {
  theme.loads++;
  const put = (what: string) => () => {
    theme.on.push(what);
    return () => void theme.off++;
  };
  return { title: put('title'), win: put('win') };
});

const screen = {} as HTMLElement;
/** Lets the theme's chunk (mocked above) arrive. */
const loaded = () => vi.dynamicImportSettled();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.stubGlobal('location', { search: '' });
  setPref('festive', true);
  theme.on.length = theme.off = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the Christmas season', () => {
  it.each([2025, 2026, 2027, 2028, 2099])('runs from 1 December through 5 January (%i)', (y) => {
    expect(inSeason(at(y, 11, 30, 23, 59, 59))).toBe(false);
    expect(inSeason(at(y, 12, 1, 0, 0))).toBe(true);
    expect(inSeason(at(y, 12, 31, 23, 59))).toBe(true);
    expect(inSeason(at(y + 1, 1, 1, 0, 0))).toBe(true);
    expect(inSeason(at(y + 1, 1, 5, 23, 59, 59))).toBe(true);
    expect(inSeason(at(y + 1, 1, 6, 0, 0))).toBe(false);
  });
  it('is 36 days long and never on from February to November', () => {
    let n = 0;
    for (let i = 0; i < 365; i++) if (inSeason(at(2027, 1, 1 + i))) n++;
    expect(n).toBe(36);
    for (let m = 2; m <= 11; m++) expect(inSeason(at(2027, m, 15))).toBe(false);
  });
  it('can be forced by the address', () => {
    expect(forced('?xmas=1')).toBe(true);
    expect(forced('?room=ABCD&xmas=0')).toBe(false);
    expect(forced('?xmas=yes')).toBe(null);
    expect(forced('')).toBe(null);
    vi.setSystemTime(at(2027, 7, 1));
    expect([seasonOpen(), festive()]).toEqual([false, false]);
    vi.stubGlobal('location', { search: '?xmas=1' });
    expect([seasonOpen(), festive()]).toEqual([true, true]);
    vi.setSystemTime(at(2027, 12, 24));
    vi.stubGlobal('location', { search: '?xmas=0' });
    expect([seasonOpen(), festive()]).toEqual([false, false]);
  });
  it('is on unless the player switched it off, which keeps the switch in Settings', () => {
    vi.setSystemTime(at(2027, 12, 24));
    expect(prefs().festive).toBe(true);
    expect(festive()).toBe(true);
    setPref('festive', false);
    expect([seasonOpen(), festive()]).toEqual([true, false]);
    vi.stubGlobal('location', { search: '?xmas=1' });
    expect(festive()).toBe(false);
  });
});

describe('dressing a screen', () => {
  it('never loads the theme out of season', async () => {
    vi.setSystemTime(at(2027, 7, 1));
    dress(screen, 'title')();
    await loaded();
    expect(theme).toMatchObject({ loads: 0, on: [], off: 0 });
    // (nor does an arena wait for it: that match is a plain one)
    vi.setSystemTime(at(2027, 12, 24));
    expect(arenaSeason()).toBe(null);
  });
  it('dresses in season and takes everything off once', async () => {
    vi.setSystemTime(at(2027, 12, 24));
    const undress = dress(screen, 'win');
    await loaded();
    expect(theme).toMatchObject({ loads: 1, on: ['win'], off: 0 });
    undress();
    undress();
    expect(theme.off).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('leaves a screen alone that went before the theme arrived', async () => {
    vi.setSystemTime(at(2027, 12, 24));
    dress(screen, 'title')();
    await loaded();
    expect(theme.on).toEqual([]);
  });
  it('goes plain by itself when the last day ends on an open page', async () => {
    vi.setSystemTime(at(2028, 1, 5, 23, 59, 0));
    dress(screen, 'title');
    await loaded();
    vi.advanceTimersByTime(30_000);
    expect(theme.off).toBe(0);
    vi.advanceTimersByTime(30_000);
    expect(theme.off).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('dressing an arena', () => {
  it('goes by the date and the switch at each match, on a page left open', async () => {
    vi.setSystemTime(at(2028, 1, 5, 23, 59, 59));
    await loadSeason();
    expect(arenaSeason()).not.toBe(null);
    setPref('festive', false);
    expect(arenaSeason()).toBe(null);
    setPref('festive', true);
    vi.setSystemTime(at(2028, 1, 6, 0, 0));
    expect(arenaSeason()).toBe(null);
  });

  /** A texture manager holding `have`. */
  const textures = (have: string[]) => ({ exists: (k: string) => have.includes(k), get: () => ({ getSourceImage: () => ({ width: 8, height: 8 }) }), addImage: (k: string) => have.push(k) }) as never;

  it('keeps what is already painted, and the plain picture where there is nothing to add', () => {
    expect(dressed(textures(['wall-grove', 'wall-grove-x']), 'wall-grove')).toBe('wall-grove-x');
    expect(dressed(textures(['p-hall']), 'p-hall')).toBe('p-hall');
    expect(dressed(textures(['pillar-hall']), 'pillar-hall')).toBe('pillar-hall');
    expect(dressed(textures(['floor-embers']), 'floor-embers')).toBe('floor-embers');
    expect(dressed(textures(['arena-plain']), 'arena-plain')).toBe('arena-plain');
  });
  it('falls back to the plain picture on a device that has no canvas to give', () => {
    const have = ['wall-bridge'];
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    expect(dressed(textures(have), 'wall-bridge')).toBe('wall-bridge');
    expect(have).toEqual(['wall-bridge']);
  });
});
