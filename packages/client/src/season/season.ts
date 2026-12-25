/**
 * The Christmas theme's switch. Always loaded, and small: the theme itself (season/xmas.ts) is a chunk of its own that is
 * fetched the first time a screen or an arena is dressed, so out of season nobody downloads it. It is paint only.
 */
import type Phaser from 'phaser';
import type { BuildStageFx } from '../render/stageFx/types';
import { prefs } from '../ui/prefs';

/** 1 December through 5 January (the twelfth day of Christmas), both included, every year. */
export const SEASON = { from: { month: 12, day: 1 }, to: { month: 1, day: 5 } } as const;

/** In season on this date, by the device's own clock and calendar (local time). The range may wrap over New Year. */
export function inSeason(d: Date): boolean {
  const at = (month: number, day: number) => month * 100 + day;
  const n = at(d.getMonth() + 1, d.getDate());
  const a = at(SEASON.from.month, SEASON.from.day);
  const b = at(SEASON.to.month, SEASON.to.day);
  return a <= b ? n >= a && n <= b : n >= a || n <= b;
}

/** `?xmas=1` / `?xmas=0` stand in for the calendar (testing); null: go by the date. */
export function forced(search: string): boolean | null {
  const v = new URLSearchParams(search).get('xmas');
  return v === '1' ? true : v === '0' ? false : null;
}

/** Christmas is on now, so Settings offers the switch. */
export const seasonOpen = (): boolean => forced(location.search) ?? inSeason(new Date());

/** The theme is on now: in season, and the player has not switched it off. */
export const festive = (): boolean => prefs().festive && seasonOpen();

/** What gets dressed: the title, and the screen after a win (the results, or a cleared ladder). */
export type Dressed = 'title' | 'win';

type Theme = Record<Dressed, (screen: HTMLElement) => () => void> & {
  /** The key of an arena picture (wall-, floor- or p-<theme>) in its Christmas dress, or `key` itself if it has none. */
  dressed(textures: Phaser.Textures.TextureManager, key: string): string;
  stageSnow: BuildStageFx;
};
let theme: Promise<Theme | null> | null = null;
let here: Theme | null = null;

/**
 * The theme's code, once per page: one file with its styles inside (a stylesheet lost on the way could not be asked for
 * again). Null when it cannot load: the game stays plain, and the next screen tries again.
 */
export function loadSeason(): Promise<Theme | null> {
  return (theme ??= import('./xmas').then(
    (x) => (here = x),
    () => (theme = null),
  ));
}

/** The theme for an arena about to be built: null when it is off or its code has not come (that match is a plain one). */
export const arenaSeason = (): Theme | null => (festive() ? here : null);

/** How often a dressed screen left open looks at the date again. */
const RECHECK_MS = 30_000;

/** Dresses a screen just drawn, if the theme is on. Returns what takes it off again: call it before the screen goes. */
export function dress(screen: HTMLElement, what: Dressed): () => void {
  if (!festive()) return () => {};
  let undress: (() => void) | null = null;
  let over = false;
  const end = () => {
    over = true;
    clearInterval(timer);
    undress?.();
    undress = null;
  };
  // (a page left open past the last day goes plain by itself)
  const timer = setInterval(() => festive() || end(), RECHECK_MS);
  void loadSeason().then((x) => {
    if (x && !over) undress = x[what](screen);
  });
  return end;
}
