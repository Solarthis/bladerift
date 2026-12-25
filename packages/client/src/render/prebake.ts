/**
 * The effects nearly every match shows (hits, parries, landings, bombs, the words over a fighter), baked into sprite sheets while
 * the menus are up: a first fight then plays them from the start instead of painting them live. Rendered in slices of a
 * few milliseconds; a match that starts first takes over what is left, but for the big ones (bakeInMatch).
 */
import type Phaser from 'phaser';
import { FX, PAL } from './fxmap';
import { bakeFrames, prewarmEffects, type FxModule } from './pixel';

const word = (text: string): [FxModule, Record<string, unknown>] => [FX.critWord, { text, label: '' }];

/** The words come first (one costs as much to paint as four of the others), the big ones last. */
export const MATCH_EFFECTS: [FxModule, Record<string, unknown>][] = [
  word('CUT!'), word('PARRY!'), word('PERFECT!'), word('EX'),
  [FX.hitSpark, {}], [FX.critHit, {}], [FX.bluntHit, {}], [FX.parry, {}], [FX.shieldBlock, {}], [FX.heavyLanding, {}], [FX.heal, {}],
  [FX.poof, { palette: PAL.smoke }], [FX.poof, { palette: PAL.dust }],
  [FX.groundSlam, {}], [FX.darkExplosion, { palette: PAL.abyss }],
];

/** After the title shows, before the first slice; then a slice and the pause that leaves the page its frames (ms). */
const FIRST = 1000;
const SLICE = 6;
const REST = 20;
let timer = 0;

/** Bakes in the background until it is done or stopPrebake is called. */
export function startPrebake(scene: Phaser.Scene) {
  stopPrebake();
  prewarmEffects(scene, MATCH_EFFECTS);
  const slice = () => {
    if (bakeFrames(SLICE)) timer = window.setTimeout(slice, REST);
  };
  timer = window.setTimeout(slice, FIRST);
}

export const stopPrebake = () => window.clearTimeout(timer);
