/** The evergreen every garland is made of, and its bulbs: on the title (xmasTitle.ts) and painted into the arenas (xmasArena.ts). */
type G = CanvasRenderingContext2D;

/** A seeded random, so the garland and the snow keep their shape when they are drawn again. */
export const seeded = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

export const BULBS = ['#ffb24a', '#ff8f3a', '#ffd27a', '#ff6a4a'];

/** A garland's coats, back to front: colour, needle length and width (in needle units), share of the points drawn. */
const COATS = [
  { color: '#07120e', len: 0.86, width: 0.2, share: 1 },
  { color: '#143526', len: 0.78, width: 0.13, share: 1 },
  { color: '#24583d', len: 0.66, width: 0.1, share: 0.8 },
  { color: '#3f7d57', len: 0.5, width: 0.08, share: 0.45 },
];
const SNOW = { color: '#dfe9fa', len: 0.34, width: 0.15, share: 0.42 };

/** A garland from x0 to x1 along `y`, its needles `u` long, with snow lying on it unless it hangs indoors. */
export function garlandAlong(g: G, x0: number, x1: number, y: (x: number) => number, u: number, rnd: () => number, snowy = true) {
  g.lineCap = 'round';
  for (const c of snowy ? [...COATS, SNOW] : COATS) {
    const lying = c === SNOW;
    g.strokeStyle = c.color;
    g.lineWidth = Math.max(0.6, u * c.width);
    g.beginPath();
    for (let x = x0; x <= x1; x += u * 0.07) {
      if (rnd() > c.share) continue;
      const a = lying ? -Math.PI / 2 + (rnd() - 0.5) * 2 : rnd() * Math.PI * 2;
      const len = u * c.len * (0.55 + rnd() * 0.45);
      const nx = x + (rnd() - 0.5) * u * 0.2;
      const ny = y(x) - (lying ? u * 0.34 * rnd() : 0);
      g.moveTo(nx, ny);
      g.lineTo(nx + Math.cos(a) * len, ny + Math.sin(a) * len * (lying ? 0.5 : 0.85));
    }
    g.stroke();
  }
}

/** A lit bulb with its glow. */
export function bulb(g: G, x: number, y: number, r: number, color: string) {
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
