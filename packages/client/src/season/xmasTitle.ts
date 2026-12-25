/** What hangs still on the title: the evergreen garland along the top edge, and the logo's snow and Santa hat. */
import { canvas, hat, pixelRatio } from './santa';

/** A seeded random, so the garland and the snow keep their shape when they are drawn again. */
const seeded = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

const BULBS = ['#ffb24a', '#ff8f3a', '#ffd27a', '#ff6a4a'];
/** The garland's coats, back to front: colour, needle length and width (in needle units), share of the points drawn. */
const COATS = [
  { color: '#07120e', len: 0.86, width: 0.2, share: 1 },
  { color: '#143526', len: 0.78, width: 0.13, share: 1 },
  { color: '#24583d', len: 0.66, width: 0.1, share: 0.8 },
  { color: '#3f7d57', len: 0.5, width: 0.08, share: 0.45 },
  { color: '#dfe9fa', len: 0.34, width: 0.15, share: 0.42, snow: true },
];

/** The needle length for a screen this high; the garland hangs about 2.7 of them down. */
const needle = (h: number) => (h <= 480 ? h * 0.022 : Math.min(24, Math.max(13, h * 0.036)));
export const garlandDrop = (h: number) => needle(h) * 2.7;

/** The garland for a screen of w x h: swags along the top edge, with warm bulbs. */
export function garland(w: number, h: number): HTMLCanvasElement {
  const u = needle(h);
  const { el, g } = canvas('x-garland', w, Math.ceil(u * 4.6));
  g.lineCap = 'round';
  const rnd = seeded(0x5e1f);
  const swags = Math.max(3, Math.round(w / 270));
  const span = w / swags;
  const dip = (x: number) => u * (0.1 + 6 * (x / span % 1) * (1 - (x / span % 1)));
  for (const c of COATS) {
    g.strokeStyle = c.color;
    g.lineWidth = Math.max(0.6, u * c.width);
    g.beginPath();
    for (let x = 0; x <= w; x += u * 0.07) {
      if (rnd() > c.share) continue;
      const a = c.snow ? -Math.PI / 2 + (rnd() - 0.5) * 2 : rnd() * Math.PI * 2;
      const len = u * c.len * (0.55 + rnd() * 0.45);
      const nx = x + (rnd() - 0.5) * u * 0.2;
      const ny = dip(x) - (c.snow ? u * 0.34 * rnd() : 0);
      g.moveTo(nx, ny);
      g.lineTo(nx + Math.cos(a) * len, ny + Math.sin(a) * len * (c.snow ? 0.5 : 0.85));
    }
    g.stroke();
  }
  const gap = span / Math.max(2, Math.round(span / (u * 3.4)));
  for (let i = 0; i < Math.round(w / gap); i++) {
    const x = (i + 0.5) * gap;
    bulb(g, x, dip(x) + u * (i % 2 ? 0.35 : 0.8), u * 0.24, BULBS[i % BULBS.length]);
  }
  return el;
}

function bulb(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  const glow = g.createRadialGradient(x, y, 0, x, y, r * 4.2);
  glow.addColorStop(0, `${color}aa`);
  glow.addColorStop(0.35, `${color}40`);
  glow.addColorStop(1, `${color}00`);
  g.fillStyle = glow;
  g.fillRect(x - r * 4.2, y - r * 4.2, r * 8.4, r * 8.4);
  for (const [c, k] of [[color, 1], ['#fff6dc', 0.5]] as const) {
    g.fillStyle = c;
    g.beginPath();
    g.ellipse(x - (1 - k) * r * 0.3, y - (1 - k) * r * 0.2, r * 0.85 * k, r * k, 0, 0, 7);
    g.fill();
  }
}

/**
 * Snow on the logo's letters and Santa's hat on the first. The letters are drawn off screen exactly where the page has
 * them; along their upper edge every run of level letter top gets a cap. It goes inside `.logo` as its first child (last
 * would turn RIFT white: its colour is on `:last-child`), so it moves with the letters, and as an image: a canvas is a
 * layer of its own, and the logo's blurred shadows would then be worked out again on every frame.
 */
export function logoSnow(logo: HTMLElement): HTMLImageElement {
  const box = logo.getBoundingClientRect();
  const css = getComputedStyle(logo);
  const fs = parseFloat(css.fontSize);
  const pad = fs * 0.5;
  const dpr = pixelRatio();
  const { el, g } = canvas('', box.width + pad * 2, box.height + pad * 2, dpr);
  const W = el.width;
  const H = el.height;

  g.font = `${fs}px ${css.fontFamily}`;
  for (const span of logo.querySelectorAll('span')) {
    const text = span.firstChild;
    if (!text) continue;
    const s = span.getBoundingClientRect();
    const letter = document.createRange();
    for (let i = 0; i < (text.textContent ?? '').length; i++) {
      letter.setStart(text, i);
      letter.setEnd(text, i + 1);
      const m = g.measureText(text.textContent![i]);
      g.fillText(text.textContent![i], letter.getBoundingClientRect().left - box.left + pad, s.top - box.top + pad + (s.height + m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2);
    }
  }
  // each pixel column's topmost letter pixel (-1: none), and the line the capitals reach
  const px = g.getImageData(0, 0, W, H).data;
  const top = Array.from({ length: W }, (_, x) => {
    for (let y = 0; y < H * 0.62; y++) if (px[(y * W + x) * 4 + 3] > 128) return y;
    return -1;
  });
  const capLine = top.reduce((a, y) => (y >= 0 && y < a ? y : a), H);
  const level = (x: number) => top[x] >= 0 && top[x] - capLine < fs * dpr * 0.13;

  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, W, H);
  const rnd = seeded(77);
  const deep = fs * dpr * 0.085;
  for (let x = 0; x < W; x++) {
    if (!level(x)) continue;
    const from = x;
    while (x + 1 < W && level(x + 1) && Math.abs(top[x + 1] - top[x]) < 1.2 * dpr) x++;
    const n = x - from + 1;
    if (n < fs * dpr * 0.1) continue;
    const p1 = rnd() * 6;
    const p2 = rnd() * 6;
    for (let c = from; c <= x; c++) {
      const k = (c - from) / n;
      const edge = Math.min(1, (Math.min(k, 1 - k) * n) / (deep * 1.1));
      const dome = deep * Math.sqrt(Math.max(0, 1 - (1 - edge) ** 2));
      const up = dome * (0.85 + 0.2 * Math.sin(k * 5 + p1));
      const down = dome * (0.45 + 0.4 * Math.max(0, Math.sin(k * 11 + p2)));
      // shade under, snow, a bright crest
      for (const [color, size] of [['#9fb4d6', up + down], ['#e9f1ff', (up + down) * 0.72], ['#ffffff', Math.max(1, up * 0.45)]] as const) {
        g.fillStyle = color;
        g.fillRect(c, top[c] - up, 1, size);
      }
    }
  }
  // the hat, tipped over the B's upper left corner
  const first = logo.querySelector('span')?.getBoundingClientRect();
  if (first) {
    const w = fs * 0.74;
    g.setTransform(dpr, 0, 0, dpr, (first.left - box.left + pad + w * 0.14) * dpr, (first.top - box.top + pad + w * 0.22) * dpr);
    g.rotate(-0.3);
    g.translate(-w / 2, -w * 0.72);
    hat(g, w / 100);
  }
  const img = new Image();
  img.className = 'x-caps';
  img.alt = '';
  img.src = el.toDataURL();
  img.style.cssText = `${el.style.cssText};left:${-pad}px;top:${-pad}px`;
  return img;
}
