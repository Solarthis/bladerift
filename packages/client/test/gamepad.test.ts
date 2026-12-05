import { describe, expect, it, vi } from 'vitest';
import { Btn } from '@bladerift/shared';
import { GamepadSource, padIntent, swallowPadButtons } from '../src/input/Controls';
import { nearest, padBack } from '../src/input/PadNav';

/** A standard-mapping pad: 17 buttons, 4 axes. */
function pad(index: number, held: number[] = [], axes: number[] = [0, 0, 0, 0]): Gamepad {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), touched: held.includes(i), value: held.includes(i) ? 1 : 0 }));
  return { index, id: `pad ${index}`, connected: true, mapping: 'standard', axes, buttons, timestamp: 0 } as unknown as Gamepad;
}

function withPads(pads: (Gamepad | null)[], fn: () => void) {
  vi.stubGlobal('navigator', { getGamepads: () => pads });
  try {
    fn();
  } finally {
    vi.unstubAllGlobals();
  }
}

describe('gamepad fighter input', () => {
  it('maps the standard layout to the fighter buttons', () => {
    const all = (i: number) => padIntent(pad(0, [i])).buttons;
    expect(all(0)).toBe(Btn.Jump);
    expect(all(12)).toBe(Btn.Jump);
    expect(all(2)).toBe(Btn.A);
    expect(all(3)).toBe(Btn.B);
    expect(all(1)).toBe(Btn.Roll);
    expect(all(5)).toBe(Btn.Skill);
    expect(all(4)).toBe(Btn.Heal);
    expect(all(6)).toBe(Btn.Block);
    expect(all(7)).toBe(Btn.Special);
    expect(all(11)).toBe(Btn.Stance);
    expect(all(8)).toBe(Btn.Stance);
    // Start is the pause button, never a fighter button
    expect(all(9)).toBe(0);
  });

  it('has a stick dead zone, a walk past it and a full run at a firm push', () => {
    expect(padIntent(pad(0, [], [0.15, 0.1, 0, 0])).moveX).toBe(0);
    const walk = padIntent(pad(0, [], [0.3, 0, 0, 0])).moveX;
    expect(walk).toBeGreaterThan(0.3);
    expect(walk).toBeLessThan(0.5);
    expect(padIntent(pad(0, [], [-0.9, 0, 0, 0])).moveX).toBe(-1);
    // down reads past the sim's 0.5 only
    expect(padIntent(pad(0, [], [0, 0.4, 0, 0])).moveY).toBe(0);
    expect(padIntent(pad(0, [], [0, 0.8, 0, 0])).moveY).toBe(1);
    // the d-pad is digital
    expect(padIntent(pad(0, [14])).moveX).toBe(-1);
    expect(padIntent(pad(0, [13])).moveY).toBe(1);
  });

  it('gives player 1 the first connected pad and player 2 the second, whatever their numbers', () => {
    // a pad unplugged from slot 0 leaves only index 1: it is player 1's now
    withPads([null, pad(1, [2])], () => {
      expect(new GamepadSource(0).read().buttons).toBe(Btn.A);
      expect(new GamepadSource(1).read().buttons).toBe(0);
    });
    withPads([pad(0, [2]), null, pad(2, [3])], () => {
      expect(new GamepadSource(0).read().buttons).toBe(Btn.A);
      expect(new GamepadSource(1).read().buttons).toBe(Btn.B);
      expect(new GamepadSource('any').read().buttons).toBe(Btn.A | Btn.B);
    });
    withPads([], () => expect(new GamepadSource('any').read()).toEqual({ moveX: 0, moveY: 0, buttons: 0 }));
  });

  it('ignores a button a menu used until it is released', () => {
    const held = [pad(0, [0])];
    withPads(held, () => {
      swallowPadButtons();
      expect(new GamepadSource(0).read().buttons).toBe(0);
    });
    withPads([pad(0, [])], () => expect(new GamepadSource(0).read().buttons).toBe(0));
    withPads([pad(0, [0])], () => expect(new GamepadSource(0).read().buttons).toBe(Btn.Jump));
  });
});

describe('gamepad menu cursor', () => {
  const r = (x: number, y: number, w = 100, h = 40) => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y }) as DOMRect;
  const el = (name: string) => ({ name }) as unknown as HTMLElement;
  // a column of three big buttons and a row of small ones under it
  const a = { el: el('a'), r: r(100, 0, 300) };
  const b = { el: el('b'), r: r(100, 60, 300) };
  const c = { el: el('c'), r: r(100, 120, 300) };
  const s1 = { el: el('s1'), r: r(100, 200) };
  const s2 = { el: el('s2'), r: r(210, 200) };
  const s3 = { el: el('s3'), r: r(320, 200) };
  const all = [a, b, c, s1, s2, s3];
  const go = (from: { r: DOMRect }, dir: 'up' | 'down' | 'left' | 'right') => nearest(from.r, dir, all.filter((x) => x.r !== from.r)) as unknown as { name: string } | null;

  it('moves to the nearest control in the direction pressed', () => {
    expect(go(a, 'down')?.name).toBe('b');
    expect(go(b, 'up')?.name).toBe('a');
    expect(go(c, 'down')?.name).toBe('s2'); // (the small button under the big one's middle)
    expect(go(s1, 'right')?.name).toBe('s2');
    expect(go(s3, 'left')?.name).toBe('s2');
    expect(go(s2, 'up')?.name).toBe('c');
  });

  it('stops at the edge', () => {
    expect(go(a, 'up')).toBeNull();
    expect(go(s3, 'right')).toBeNull();
    expect(go(a, 'left')).toBeNull();
  });
});

describe('gamepad back (B)', () => {
  it('consumes a held B before an overlay closes itself on Escape, so the resumed fighter does not roll', () => {
    // the move list: its own Escape handler closes it and resumes the match (preventDefault, no Back button needed)
    class El {
      isConnected = true;
      dispatchEvent(e: { type: string; preventDefault: () => void }) {
        if (e.type === 'keydown') e.preventDefault();
        return true;
      }
      querySelectorAll() {
        return [];
      }
    }
    class Ev {
      defaultPrevented = false;
      constructor(readonly type: string) {}
      preventDefault() {
        this.defaultPrevented = true;
      }
    }
    const overlay = new El();
    const b = pad(0, [1]);
    vi.stubGlobal('navigator', { getGamepads: () => [b] });
    vi.stubGlobal('HTMLElement', El);
    vi.stubGlobal('KeyboardEvent', Ev);
    vi.stubGlobal('document', { activeElement: overlay, body: overlay });
    try {
      padBack(overlay as unknown as HTMLElement);
      const src = new GamepadSource('any');
      expect(src.read().buttons & Btn.Roll).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
    // once B is let go, the next press rolls as usual
    withPads([pad(0)], () => expect(new GamepadSource('any').read().buttons & Btn.Roll).toBe(0));
    withPads([pad(0, [1])], () => expect(new GamepadSource('any').read().buttons & Btn.Roll).toBe(Btn.Roll));
  });
});
