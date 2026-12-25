/**
 * Packs the drawn parts of an effect's frames into one sheet. An effect fills its frame for a few moments only, so the
 * sheet is a third to a tenth of the full frames laid side by side.
 */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The smallest box around the pixels that are not clear, or null for an empty frame. */
export function drawnBox(px: Uint32Array, w: number, h: number): Box | null {
  let x0 = w;
  let x1 = -1;
  let y0 = h;
  let y1 = -1;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      if (!px[i]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Lays boxes out on shelves, tallest first, a clear pixel between them. The sheet's top left pixel stays clear. */
export function packShelves(sizes: { w: number; h: number }[]): { w: number; h: number; at: { x: number; y: number }[] } {
  const area = sizes.reduce((a, s) => a + (s.w + 1) * (s.h + 1), 0);
  const w = Math.max(Math.ceil(Math.sqrt(area) * 1.1), 2 + sizes.reduce((a, s) => Math.max(a, s.w), 0));
  const at = sizes.map(() => ({ x: 0, y: 0 }));
  let x = 2;
  let y = 0;
  let shelf = 1;
  for (const i of sizes.map((_, n) => n).sort((a, b) => sizes[b].h - sizes[a].h)) {
    const s = sizes[i];
    if (x + s.w > w) {
      x = 0;
      y += shelf + 1;
      shelf = 1;
    }
    at[i] = { x, y };
    x += s.w + 1;
    shelf = Math.max(shelf, s.h);
  }
  return { w, h: y + shelf, at };
}
