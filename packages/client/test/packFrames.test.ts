import { describe, expect, it } from 'vitest';
import { drawnBox, packShelves } from '../src/render/packFrames';

describe('drawnBox', () => {
  it('finds the drawn part of a frame, to the edges', () => {
    const px = new Uint32Array(6 * 4);
    expect(drawnBox(px, 6, 4)).toBeNull();
    px[1 * 6 + 2] = 1;
    expect(drawnBox(px, 6, 4)).toEqual({ x: 2, y: 1, w: 1, h: 1 });
    px[3 * 6 + 5] = 0xff000000;
    px[0] = 7;
    expect(drawnBox(px, 6, 4)).toEqual({ x: 0, y: 0, w: 6, h: 4 });
  });
});

describe('packShelves', () => {
  it('keeps every box inside the sheet, apart from the others and off the clear pixel', () => {
    const sizes = Array.from({ length: 60 }, (_, i) => ({ w: 1 + ((i * 37) % 90), h: 1 + ((i * 53) % 70) }));
    const { w, h, at } = packShelves(sizes);
    sizes.forEach((s, i) => {
      const p = at[i];
      expect(p.x + s.w).toBeLessThanOrEqual(w);
      expect(p.y + s.h).toBeLessThanOrEqual(h);
      expect(p.x > 1 || p.y > 0).toBe(true);
      for (let j = 0; j < i; j++) {
        const q = at[j];
        const apart = p.x + s.w < q.x || q.x + sizes[j].w < p.x || p.y + s.h < q.y || q.y + sizes[j].h < p.y;
        expect(apart).toBe(true);
      }
    });
  });

  it('takes one box, and none', () => {
    expect(packShelves([{ w: 50, h: 10 }]).w).toBeGreaterThanOrEqual(52);
    expect(packShelves([]).h).toBe(1);
  });
});
