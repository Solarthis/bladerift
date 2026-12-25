/**
 * Christmas on the stages. Everything that stands still is painted once into a copy of the arena's own picture (wall,
 * floor, ledge), so it keeps the arena's parallax and light and costs nothing per frame; only the falling snow moves.
 * Paint only, and always behind the fighters.
 */
import type Phaser from 'phaser';
import type { BuildStageFx } from '../render/stageFx/types';
import { BULBS, bulb, garlandAlong, seeded } from './evergreen';

type G = CanvasRenderingContext2D;
type Rect = readonly [x0: number, y0: number, x1: number, y1: number];

/** What an arena gets. Places are in px of its painted wall (1024 x 683), read off the picture. */
interface Dressing {
  /** Garlands from (x0, y0) to (x1, y1), sagging by `sag`. */
  garlands?: readonly (readonly [x0: number, y0: number, x1: number, y1: number, sag: number])[];
  /** Under a roof: no snow on the garlands, floor or ledges. */
  indoors?: true;
  wreaths?: readonly (readonly [x: number, y: number])[];
  /** Where snow lies on whatever has a top edge, and how thickly (0..1). */
  dust?: readonly Rect[];
  dustK?: number;
  /** The depth of the drift against the foot of the wall. */
  drift?: number;
  /** The share of the floor under snow. */
  floor?: number;
  icicles?: true;
  /** Flakes in the air. */
  flakes: number;
}

const DRESSING: Record<string, Dressing> = {
  hall: {
    // (hung from the shields, under the paintings; the outer ones meet their mirrored halves in the next copy of the wall)
    garlands: [[-72, 470, 72, 470, 30], [72, 470, 437, 470, 44], [437, 470, 586, 470, 30], [586, 470, 952, 470, 44], [952, 470, 1096, 470, 30]],
    indoors: true,
    flakes: 14,
  },
  bridge: {
    garlands: [[66, 262, 340, 262, 34], [396, 262, 668, 262, 34], [722, 262, 960, 262, 34]],
    wreaths: [[39, 308], [367, 308], [694, 308], [987, 308]],
    dust: [[0, 180, 76, 200], [330, 180, 404, 200], [656, 180, 732, 200], [948, 180, 1024, 200], [76, 212, 948, 256], [0, 326, 1024, 346], [0, 398, 1024, 456], [0, 572, 1024, 632]],
    dustK: 0.9,
    drift: 40,
    floor: 0.32,
    icicles: true,
    flakes: 40,
  },
  embers: { dust: [[0, 566, 1024, 592]], dustK: 0.6, flakes: 34 },
  crypt: { dust: [[0, 180, 1024, 683]], dustK: 0.5, floor: 0.14, icicles: true, flakes: 14 },
  grove: {
    garlands: [[190, 150, 372, 300, 46], [372, 300, 640, 250, 60], [640, 250, 906, 190, 60]],
    dust: [[0, 0, 1024, 683]],
    dustK: 0.75,
    drift: 48,
    floor: 0.36,
    icicles: true,
    flakes: 64,
  },
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** (kept on the CPU: its pixels are read back) */
function sheet(w: number, h: number): { el: HTMLCanvasElement; g: G } {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  return { el, g: el.getContext('2d', { willReadFrequently: true })! };
}

/**
 * Snow on every top edge in a part of the picture: where a pixel's surroundings are lighter just below than just above,
 * something catches the light from over it, and that is where snow would lie. A few px thick, in the picture's own shapes.
 * Worked out at half size (a match waits for it) and laid over the picture as one smooth layer.
 */
function dust(g: G, [x0, y0, x1, y1]: Rect, k: number) {
  const top = Math.max(0, y0 - 6);
  const bottom = Math.min(g.canvas.height, y1 + 6);
  const w = Math.ceil((x1 - x0) / 2);
  const h = Math.ceil((bottom - top) / 2);
  const half = sheet(w, h);
  half.g.drawImage(g.canvas, x0, top, w * 2, h * 2, 0, 0, w, h);
  const d = half.g.getImageData(0, 0, w, h);
  const px = d.data;
  // brightness, averaged over 5 px along the row (single stones and leaves, not single pixels)
  const lum = new Float32Array(w * h);
  const row = new Float32Array(w + 5);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) row[x + 2] = px[i] * 0.06 + px[i + 1] * 0.118 + px[i + 2] * 0.022;
    row[0] = row[1] = row[2];
    row[w + 2] = row[w + 3] = row[w + 1];
    let sum = row[0] + row[1] + row[2] + row[3];
    for (let x = 0, at = y * w; x < w; x++) {
      sum += row[x + 4];
      lum[at + x] = sum;
      sum -= row[x];
    }
  }
  const lit = new Uint32Array(px.buffer);
  lit.fill(0);
  const thick = new Float32Array(w);
  // (the colour of the snow, its share of the pixel in the top byte)
  const snow = (218 << 16) | (191 << 8) | 176;
  for (let y = Math.min((y1 - top) >> 1, h - 3); y >= Math.max(1, (y0 - top) >> 1); y--) {
    for (let x = 0, i = y * w; x < w; x++, i++) {
      const under = lum[i + 2 * w];
      // (a lamp is not a ledge)
      const edge = under < 110 ? Math.min(1, (under - lum[i - w] - 9) / 14) : 0;
      const fall = thick[x] * 0.6 - 0.11;
      const a = edge > fall ? edge : fall;
      if (a <= 0) thick[x] = 0;
      else lit[i] = ((((thick[x] = a) * k * 255) << 24) | snow) >>> 0;
    }
  }
  half.g.putImageData(d, 0, 0);
  g.drawImage(half.el, x0, top, w * 2, h * 2);
}

/** Snow blown against the foot of the wall. Level at both ends, so it goes on in the mirrored copy beside it. */
function drift(g: G, depth: number) {
  const { width: w, height: h } = g.canvas;
  const wave = (x: number, n: number) => Math.cos((x / w) * Math.PI * n);
  const shade = g.createLinearGradient(0, h - depth, 0, h);
  for (const [at, c] of [[0, '#c3d1ea'], [0.35, '#9aacd0'], [1, '#5f7098']] as const) shade.addColorStop(at, c);
  g.fillStyle = shade;
  g.beginPath();
  g.moveTo(0, h);
  for (let x = 0; x <= w; x += 2) g.lineTo(x, h - depth * (0.6 + 0.2 * wave(x, 5) + 0.12 * wave(x, 11) + 0.05 * wave(x, 23) + 0.03 * wave(x, 61)));
  g.lineTo(w, h);
  g.fill();
}

function wreath(g: G, x: number, y: number, rnd: () => number) {
  const r = 15;
  for (const [color, len] of [['#0b1a14', 8], ['#1f4a35', 6.5], ['#3c7855', 5]] as const) {
    g.strokeStyle = color;
    g.lineWidth = 1.8;
    g.beginPath();
    for (let i = 0; i < 90; i++) {
      const a = rnd() * 6.283;
      const b = a + (rnd() - 0.5) * 2.4;
      const nx = x + Math.cos(a) * r;
      const ny = y + Math.sin(a) * r;
      g.moveTo(nx, ny);
      g.lineTo(nx + Math.cos(b) * len, ny + Math.sin(b) * len);
    }
    g.stroke();
  }
  for (const a of [-2.7, -1.57, -0.44]) bulb(g, x + Math.cos(a) * r, y + Math.sin(a) * r, 2.6, BULBS[0]);
  // the bow at its foot: two loops and two tails
  g.fillStyle = '#a81e2c';
  g.beginPath();
  for (const s of [-1, 1]) {
    g.moveTo(x, y + r);
    g.quadraticCurveTo(x + s * r * 0.7, y + r * 0.4, x + s * r * 0.8, y + r);
    g.quadraticCurveTo(x + s * r * 0.6, y + r * 1.45, x, y + r);
    g.lineTo(x + s * r * 0.5, y + r * 1.9);
    g.lineTo(x + s * r * 0.12, y + r * 1.7);
  }
  g.fill();
  g.fillStyle = '#e04a50';
  g.beginPath();
  g.arc(x, y + r * 1.02, r * 0.2, 0, 7);
  g.fill();
}

function paintWall(g: G, dress: Dressing) {
  const rnd = seeded(977);
  for (const r of dress.dust ?? []) dust(g, r, dress.dustK ?? 1);
  if (dress.drift) drift(g, dress.drift);
  const u = 15;
  const lights: [x: number, y: number][] = [];
  for (const [x0, y0, x1, y1, sag] of dress.garlands ?? []) {
    const y = (x: number) => {
      const t = (x - x0) / (x1 - x0);
      return y0 + (y1 - y0) * t + sag * 4 * t * (1 - t);
    };
    garlandAlong(g, x0, x1, y, u, rnd, !dress.indoors);
    const n = Math.round((x1 - x0) / (u * 2.6));
    for (let i = 0; i < n; i++) {
      const x = x0 + ((x1 - x0) * (i + 0.5)) / n;
      lights.push([x, y(x) + u * (i % 2 ? 0.35 : 0.8)]);
    }
  }
  lights.forEach(([x, y], i) => bulb(g, x, y, 5, BULBS[i % BULBS.length]));
  for (const [x, y] of dress.wreaths ?? []) wreath(g, x, y, rnd);
}

/** Seamless noise (0..255), n x n: a wrapped grid of random greys blown up smoothly, finer and fainter layer on layer. */
function noise(n: number, cells: readonly number[], rnd: () => number): G {
  const { g } = sheet(n, n);
  cells.forEach((c, layer) => {
    // (two cells more on every side, wrapped round, so the edges are smoothed with what comes after them)
    const grid = sheet(c + 4, c + 4);
    const im = grid.g.createImageData(c + 4, c + 4);
    const v = Array.from({ length: c * c }, () => rnd() * 255);
    for (let i = 0; i < (c + 4) ** 2; i++) {
      const cx = ((i % (c + 4)) + c - 2) % c;
      const cy = (Math.floor(i / (c + 4)) + c - 2) % c;
      im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v[cy * c + cx];
      im.data[i * 4 + 3] = 255;
    }
    grid.g.putImageData(im, 0, 0);
    g.globalAlpha = 0.5 ** layer;
    const s = n / c;
    g.drawImage(grid.el, -2 * s, -2 * s, (c + 4) * s, (c + 4) * s);
  });
  g.globalAlpha = 1;
  return g;
}

/** How white the floor's snow is, and how much of it (DRESSING): more of either hides the outline of the grey heroes. */
const SNOW_ALPHA = 0.56;

/** The lie of the floor's snow, the same in every arena: worked out once. */
let lie: ImageData | null = null;

/** Snow lying in patches over `share` of the floor. */
function paintFloor(g: G, share: number) {
  const n = 256;
  const w = g.canvas.width;
  lie ??= noise(n, [4, 9, 21, 47], seeded(5)).getImageData(0, 0, n, n);
  const d = new ImageData(new Uint8ClampedArray(lie.data), n, n);
  const px = d.data;
  const stone = sheet(n, n);
  // (from the canvas: drawing the picture itself again would decode it twice)
  stone.g.drawImage(g.canvas, 0, 0, n, n);
  const s = stone.g.getImageData(0, 0, n, n).data;
  // the height it takes to cover that share
  const counts = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) counts[px[i]]++;
  let line = 255;
  for (let left = n * n * share; line > 0 && (left -= counts[line]) > 0; ) line--;
  for (let i = 0; i < px.length; i += 4) {
    // the joints between the stones are dark: snow gathers there first
    const joint = Math.max(0, 46 - s[i + 1]) * 0.6;
    const k = clamp01((px[i] + joint - line) / 18);
    px[i] = 204;
    px[i + 1] = 218;
    px[i + 2] = 244;
    px[i + 3] = 255 * k * SNOW_ALPHA;
  }
  const snow = sheet(n, n);
  snow.g.putImageData(d, 0, 0);
  g.drawImage(snow.el, 0, 0, w, g.canvas.height);
}

/** Snow along the top of the ledge strip, from its own upper edge down: the edge the fighters stand on stays where it was. */
function paintLedge(g: G, icicles: boolean) {
  const { width: w, height: h } = g.canvas;
  const px = g.getImageData(0, 0, w, h).data;
  const solid = (x: number, y: number) => px[(y * w + x) * 4 + 3] >= 128;
  const rnd = seeded(3);
  const p = [rnd() * 6, rnd() * 6, rnd() * 6];
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h && !solid(x, y)) y++;
    if (y === h) continue;
    // (whole waves over the strip's width: it repeats without a seam)
    const a = (x / w) * Math.PI * 2;
    const deep = 8 + 3 * Math.sin(a * 7 + p[0]) + 2.5 * Math.sin(a * 17 + p[1]) + 1.5 * Math.sin(a * 41 + p[2]);
    for (const [color, size] of [['#8fa6cc', deep + 2], ['#d5e2f7', deep * 0.75], ['#f4f8ff', 2.5]] as const) {
      g.fillStyle = color;
      g.fillRect(x, y, 1, size);
    }
    if (!icicles || x < 4 || x > w - 4 || rnd() > 0.03) continue;
    let foot = h - 1;
    while (foot > y && !solid(x, foot)) foot--;
    const len = Math.min(8 + rnd() * 14, h - 1 - foot);
    if (len < 5) continue;
    g.fillStyle = 'rgba(190, 215, 250, 0.75)';
    g.beginPath();
    g.moveTo(x - 2.5, foot - 3);
    g.lineTo(x + 2.5, foot - 3);
    g.lineTo(x, foot + len);
    g.fill();
  }
}

/** The key of the arena picture `key` (wall-, floor- or p-<theme>) in its Christmas dress, painted on first use; `key` itself when it stays plain. */
export function dressed(textures: Phaser.Textures.TextureManager, key: string): string {
  const [part, theme] = key.split('-');
  const dress = DRESSING[theme];
  if (!dress || !['wall', 'floor', 'p'].includes(part) || (part === 'floor' && !dress.floor) || (part === 'p' && dress.indoors)) return key;
  const own = `${key}-x`;
  if (textures.exists(own)) return own;
  try {
    const plain = textures.get(key).getSourceImage() as HTMLImageElement;
    const { el, g } = sheet(plain.width, plain.height);
    g.drawImage(plain, 0, 0);
    if (part === 'wall') paintWall(g, dress);
    else if (part === 'floor') paintFloor(g, dress.floor!);
    else paintLedge(g, !!dress.icicles);
    // (as an image, not a CanvasTexture: that would keep a second copy of the pixels)
    textures.addImage(own, el as unknown as HTMLImageElement);
    return own;
  } catch {
    // (a phone short of memory gives no canvas: the fight goes on in the plain arena)
    return key;
  }
}

const FLAKE = 'x-flake';
const wrap = (v: number) => v - Math.floor(v);

/** The falling snow: a few soft dots drifting round and round the view, behind the fighters. */
export const snowfall: BuildStageFx = ({ scene, theme, quality }) => {
  if (!scene.textures.exists(FLAKE)) {
    const { el, g } = sheet(12, 12);
    const soft = g.createRadialGradient(6, 6, 0, 6, 6, 6);
    soft.addColorStop(0, '#fff');
    soft.addColorStop(0.45, 'rgba(255, 255, 255, 0.8)');
    soft.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = soft;
    g.fillRect(0, 0, 12, 12);
    scene.textures.addImage(FLAKE, el as unknown as HTMLImageElement);
  }
  const rnd = seeded(41);
  const n = Math.round((DRESSING[theme]?.flakes ?? 0) * (quality === 'low' ? 0.5 : 1));
  const flakes = Array.from({ length: n }, () => {
    // near flakes are larger, brighter and faster
    const z = 0.4 + rnd() * 0.6;
    const img = scene.add.image(0, 0, FLAKE).setDepth(7.3).setTint(theme === 'embers' ? 0xe8d8d0 : 0xdfe9ff).setScale((1.4 + 2.2 * z) / 12).setAlpha(0.35 + 0.35 * z);
    // (x and y are shares of the view, so the air is as full of snow close up as far out)
    return { img, z, x: rnd(), y: rnd(), ph: rnd() * 6.28 };
  });
  let t = 0;
  let camX = NaN;
  let camY = 0;
  return {
    update(dt, cam) {
      t += dt;
      const w = cam.width / cam.zoom + 40;
      const h = cam.height / cam.zoom + 40;
      const { x: cx, y: cy } = cam.midPoint;
      // the snow is in the world: the camera passes it by
      const dx = Number.isNaN(camX) ? 0 : camX - cx;
      const dy = Number.isNaN(camX) ? 0 : camY - cy;
      camX = cx;
      camY = cy;
      const gust = 8 * Math.sin(t * 0.4);
      for (const f of flakes) {
        f.x = wrap(f.x + (dx + (gust * f.z + 8 * Math.sin(t * 0.9 + f.ph)) * dt) / w);
        f.y = wrap(f.y + (dy + (16 + 26 * f.z) * dt) / h);
        f.img.setPosition(cx + (f.x - 0.5) * w, cy + (f.y - 0.5) * h);
      }
    },
    destroy() {
      for (const f of flakes) f.img.destroy();
      flakes.length = 0;
    },
  };
};
