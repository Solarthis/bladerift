import { describe, expect, it } from 'vitest';
import { FramePacer } from '../src/game/pacing';

/** Game steps a second on a screen of `hz`, once the pacer has seen a second of it. */
function rate(hz: number, full = false) {
  const p = new FramePacer();
  p.full = full;
  let steps = 0;
  for (let i = 0; i < hz * 3; i++) {
    // (display timestamps wobble a little)
    const t = 1000 + (i * 1000) / hz + (i % 3) * 0.2;
    p.tick(t, () => i >= hz && steps++);
  }
  return steps / 2;
}

describe('frame pacing', () => {
  it.each([[60, 60], [90, 90], [120, 60], [144, 72], [240, 60]])('a %i Hz screen runs %i game steps a second', (hz, want) => {
    expect(Math.abs(rate(hz) - want)).toBeLessThanOrEqual(1);
  });

  it('high refresh rate runs every display frame', () => {
    expect(rate(120, true)).toBe(120);
  });

  it('a pause does not teach it a wrong interval', () => {
    const p = new FramePacer();
    for (let i = 0; i < 60; i++) p.tick(i * (1000 / 120), () => {});
    p.tick(9000, () => {});
    expect(p.vsync).toBeCloseTo(1000 / 120, 1);
  });
});
