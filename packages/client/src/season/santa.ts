/**
 * Santa's sleigh and four reindeer: vector shapes painted once into a small sprite sheet, so there is nothing to download
 * or credit. The browser then moves it (transforms only), so a flight costs no script per frame.
 */
const TAU = Math.PI * 2;
const PAIRS = 4;
/** The team's box in the drawing's own units, and how many gallop frames the sheet stacks. */
const TEAM_W = 84 + PAIRS * 40;
const TEAM_H = 74;
const FRAMES = 4;

type G = CanvasRenderingContext2D;
export type Point = readonly [x: number, y: number];

export const pixelRatio = () => Math.min(2, devicePixelRatio || 1);

/** A canvas of w x h css px at the screen's sharpness, its context already in css px. */
export function canvas(cls: string, w: number, h: number, dpr = pixelRatio()): { el: HTMLCanvasElement; g: G } {
  const el = document.createElement('canvas');
  el.className = cls;
  el.setAttribute('aria-hidden', 'true');
  el.width = Math.ceil(w * dpr);
  el.height = Math.ceil(h * dpr);
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;
  const g = el.getContext('2d')!;
  g.scale(dpr, dpr);
  return { el, g };
}

const fill = (g: G, color: string, path: () => void) => {
  g.fillStyle = color;
  g.beginPath();
  path();
  g.fill();
};
const line = (g: G, color: string, width: number, path: () => void) => {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  path();
  g.stroke();
};
const dot = (g: G, color: string, x: number, y: number, r: number) => fill(g, color, () => g.arc(x, y, r, 0, TAU));

/** A wrapped gift, `s` wide, centred on (x, y). */
function gift(g: G, x: number, y: number, s: number, paper: string, ribbon: string) {
  g.fillStyle = paper;
  g.fillRect(x - s / 2, y - s / 2, s, s);
  g.fillStyle = ribbon;
  g.fillRect(x - s / 10, y - s / 2, s / 5, s);
  g.fillRect(x - s / 2, y - s / 10, s, s / 5);
}

/** One reindeer facing right, its feet around y 0, about 34 units long. `k` is the gallop frame. */
function reindeer(g: G, x: number, y: number, k: number, redNose: boolean) {
  g.save();
  g.translate(x, y);
  const a = (k / FRAMES) * TAU;
  const leg = (hx: number, hy: number, phase: number, back: boolean) => {
    const t = Math.sin(a + phase);
    const kx = hx + t * 5 + (back ? -1.5 : 1.5);
    g.moveTo(hx, hy);
    g.lineTo(kx, hy + 6);
    g.lineTo(kx + t * 5 + (back ? -3 : 2.5), hy + 11.5 - Math.abs(t) * 2.5);
  };
  // the far legs, the body, the near legs
  line(g, '#4a2e1f', 1.9, () => (leg(-7.5, -11, 2.2, true), leg(7, -11.5, 0.9, false)));
  fill(g, '#7a5236', () => g.ellipse(0, -14, 11.5, 5.2, -0.06, 0, TAU));
  fill(g, '#a2764f', () => g.ellipse(0.5, -16, 9.5, 2.6, -0.06, 0, TAU));
  line(g, '#7a5236', 2.1, () => (leg(-8.5, -11.5, 0, true), leg(8, -12, 2.9, false)));
  // neck, head, ear, tail
  fill(g, '#7a5236', () => {
    g.moveTo(6, -17);
    g.quadraticCurveTo(12, -20, 13, -27);
    g.lineTo(17.5, -25);
    g.quadraticCurveTo(17, -17, 10.5, -11.5);
    g.moveTo(12.5, -28.5);
    g.quadraticCurveTo(17, -30, 21.5, -25.5);
    g.quadraticCurveTo(22.5, -23.3, 20.5, -23);
    g.quadraticCurveTo(16, -23, 13.5, -24.5);
    g.moveTo(13, -28);
    g.lineTo(9.6, -29.6);
    g.lineTo(12.4, -26.2);
  });
  fill(g, '#f3e8d4', () => g.ellipse(-11.6, -16.6, 2.2, 1.5, -0.7, 0, TAU));
  // antlers
  line(g, '#e6d1aa', 1.25, () => {
    g.moveTo(14, -28.5);
    g.quadraticCurveTo(10, -33, 11, -38.5);
    g.moveTo(11.6, -32.5);
    g.lineTo(7.6, -35);
    g.moveTo(11, -35.5);
    g.lineTo(14, -38.5);
    g.moveTo(15.4, -28.8);
    g.quadraticCurveTo(14.6, -33.5, 17.4, -37.5);
    g.moveTo(15.3, -32.8);
    g.lineTo(18.6, -33.8);
  });
  // the harness and its bell
  line(g, '#cf2a36', 1.8, () => {
    g.moveTo(8.6, -20);
    g.lineTo(12.4, -12);
    g.moveTo(1, -19.4);
    g.lineTo(1.6, -9);
  });
  dot(g, '#ffd98a', 11, -15.4, 1.1);
  dot(g, '#120b08', 17.2, -26.6, 0.7);
  if (redNose) {
    const glow = g.createRadialGradient(21.8, -24.4, 0, 21.8, -24.4, 8);
    glow.addColorStop(0, 'rgba(255, 80, 60, 0.95)');
    glow.addColorStop(0.3, 'rgba(255, 60, 40, 0.45)');
    glow.addColorStop(1, 'rgba(255, 60, 40, 0)');
    g.fillStyle = glow;
    g.fillRect(13, -33, 18, 18);
    dot(g, '#ff4a38', 21.8, -24.4, 1.7);
  } else dot(g, '#1a0f0a', 21.4, -24.4, 1);
  g.restore();
}

/** Santa in his sleigh, the runners on y 4. */
function sleigh(g: G, x: number, y: number, k: number) {
  const a = (k / FRAMES) * TAU;
  const bob = Math.sin(a) * 0.7;
  g.save();
  g.translate(x, y);
  // the sack behind him, two gifts on top (well clear of the hat's pompom)
  gift(g, -30, -41.5, 8, '#2f8f52', '#ffd98a');
  gift(g, -21, -44.5, 8, '#8a4bd0', '#ffe9b0');
  fill(g, '#6a452b', () => {
    g.moveTo(-26, -14);
    g.bezierCurveTo(-41, -26, -36, -42, -22, -40.5);
    g.bezierCurveTo(-8, -41, -4, -26, -8, -14);
  });
  fill(g, '#8d6140', () => {
    g.moveTo(-23, -16);
    g.bezierCurveTo(-34, -27, -30, -39, -22, -37.5);
    g.bezierCurveTo(-14, -36, -14, -26, -16, -16);
  });
  // coat, belt, the arm with the reins
  g.translate(0, bob);
  fill(g, '#b51f2d', () => {
    g.moveTo(-9, -12);
    g.bezierCurveTo(-12, -30, -6, -37, 2, -37);
    g.bezierCurveTo(11, -36, 13, -24, 11, -12);
  });
  fill(g, '#e2414b', () => {
    g.moveTo(1, -12);
    g.bezierCurveTo(3, -26, 3, -34, 4, -36.6);
    g.bezierCurveTo(11, -35, 13, -24, 11, -12);
  });
  g.fillStyle = '#20130f';
  g.fillRect(-9.6, -19.6, 21.6, 3.2);
  g.fillStyle = '#ffd98a';
  g.fillRect(4.4, -20.2, 4.4, 4.4);
  line(g, '#b51f2d', 5, () => {
    g.moveTo(3, -31);
    g.quadraticCurveTo(10, -27, 17, -28.5);
  });
  line(g, '#fbf7ee', 5.2, () => {
    g.moveTo(16.4, -28.6);
    g.lineTo(17.4, -28.8);
  });
  dot(g, '#20130f', 20.4, -29, 2.5);
  // face, beard, nose, eye
  dot(g, '#f0b795', 4.4, -42.6, 5.6);
  fill(g, '#fbf7ee', () => {
    g.moveTo(-1.4, -43);
    g.bezierCurveTo(-2.4, -33, 5, -28.6, 10.4, -32.6);
    g.bezierCurveTo(13.4, -35.6, 12, -39, 10.4, -41);
    g.quadraticCurveTo(6.6, -38.6, 3, -42.4);
  });
  dot(g, '#e98f78', 10, -42.8, 1.5);
  dot(g, '#1a0f0a', 7.2, -44.4, 0.8);
  // the hat, its tail streaming behind
  const tail = Math.sin(a) * 2;
  fill(g, '#d2303b', () => {
    g.moveTo(-2.4, -45.4);
    g.bezierCurveTo(-1, -54, 6, -55.6, 9.8, -46.6);
    g.moveTo(3.4, -53);
    g.bezierCurveTo(-3, -56.5, -8, -54 + Math.cos(a) * 1.4, -10.6, -50.6 + tail);
    g.bezierCurveTo(-7, -51.6, -4, -50.6, -1.6, -47);
  });
  dot(g, '#ffffff', -11.4, -49.6 + tail, 2.6);
  line(g, '#ffffff', 3.3, () => {
    g.moveTo(-2, -45.6);
    g.quadraticCurveTo(4, -48.4, 10, -46.4);
  });
  g.translate(0, -bob);
  // the body, its gold trim and the runners
  fill(g, '#7d1424', () => {
    g.moveTo(-33, -27);
    g.bezierCurveTo(-37, -14, -28, -2, -12, -2);
    g.lineTo(18, -2);
    g.bezierCurveTo(28, -3, 31, -12, 27, -19);
    g.bezierCurveTo(25, -23, 20, -21, 21.4, -17.4);
    g.bezierCurveTo(16, -10, 2, -12.6, -12, -14.6);
    g.bezierCurveTo(-24, -16, -28, -20, -33, -27);
  });
  fill(g, '#ab2438', () => g.ellipse(-4, -7.6, 14, 2.9, 0.03, 0, TAU));
  line(g, '#f0c05a', 1.6, () => {
    g.moveTo(-33, -27);
    g.bezierCurveTo(-28, -20, -24, -16, -12, -14.6);
    g.bezierCurveTo(2, -12.6, 16, -10, 21.4, -17.4);
  });
  line(g, '#ffd98a', 1.9, () => {
    g.moveTo(-34, 4);
    g.lineTo(24, 4);
    g.bezierCurveTo(33, 4, 36, -4, 31, -6.6);
    g.moveTo(-18, -2.4);
    g.lineTo(-20, 4);
    g.moveTo(12, -2.4);
    g.lineTo(13, 4);
  });
  g.restore();
}

/** The whole team, `w` css px wide: FRAMES pictures of `h` css px, one under the other. */
function teamSheet(w: number, h: number): HTMLCanvasElement {
  const { el: bare, g } = canvas('', w, h * FRAMES);
  g.lineCap = g.lineJoin = 'round';
  for (let f = 0; f < FRAMES; f++) {
    g.save();
    g.beginPath();
    g.rect(0, h * f, w, h);
    g.clip();
    g.translate(0, h * f);
    g.scale(w / TEAM_W, w / TEAM_W);
    // the reins: one slack line from Santa's hand over every back
    line(g, 'rgba(255, 217, 138, 0.8)', 0.9, () => {
      g.moveTo(60, 35);
      for (let i = 0; i < PAIRS; i++) g.quadraticCurveTo(64 + i * 40, 47 - i * 0.6, 99 + i * 40, 42.6 - i * 1.2);
    });
    sleigh(g, 40, 64, f);
    for (let i = 0; i < PAIRS; i++) reindeer(g, 92 + i * 40, 62 - i * 1.2 + Math.sin(((f + i) / FRAMES) * TAU) * 1.2, (f + i * 1.5) % FRAMES, i === PAIRS - 1);
    g.restore();
  }
  // a dark halo, baked in: the sky behind them is the moon at one moment and the rift's burning clouds the next
  const out = canvas('', w, h * FRAMES);
  out.g.shadowColor = '#0a0518';
  out.g.shadowBlur = out.el.width * 0.02;
  out.g.drawImage(bare, 0, 0, w, h * FRAMES);
  return out.el;
}

/** Santa's hat in a box 100 wide and 80 high (times `s`), its brim along the bottom. */
export function hat(g: G, s: number) {
  g.save();
  g.scale(s, s);
  g.lineCap = g.lineJoin = 'round';
  const felt = g.createLinearGradient(10, 10, 90, 60);
  felt.addColorStop(0, '#e2414b');
  felt.addColorStop(0.55, '#b51f2d');
  felt.addColorStop(1, '#7a1220');
  g.fillStyle = felt;
  g.beginPath();
  g.moveTo(14, 60);
  g.bezierCurveTo(16, 26, 40, 4, 62, 10);
  g.bezierCurveTo(84, 16, 94, 34, 92, 54);
  g.bezierCurveTo(86, 42, 78, 36, 72, 36);
  g.bezierCurveTo(76, 46, 78, 54, 78, 60);
  g.closePath();
  g.fill();
  line(g, 'rgba(80, 8, 18, 0.55)', 2.4, () => {
    g.moveTo(72, 36);
    g.bezierCurveTo(66, 28, 58, 24, 48, 25);
  });
  dot(g, '#c3cfe4', 91, 60, 9.4);
  dot(g, '#fbfcff', 90, 58, 8.6);
  for (const [dy, r, c] of [[2.4, 8, '#aebbd6'], [0, 7.8, '#fbfcff']] as const)
    for (let i = 0; i <= 9; i++) dot(g, c, 10 + i * 8, 64 + dy + Math.sin(i * 1.9) * 1.2, r + (i % 3) * 0.7);
  g.restore();
}

/** Santa's way across a layer of the page: how wide the team is, and its middle (css px) for 0..1 of the flight. */
export interface Lane {
  w: number;
  at: (p: number) => Point;
}

/** The team's height for its width: whole px, so no sliver of the next frame shows. */
export const teamHeight = (w: number) => Math.round((w * TEAM_H) / TEAM_W);

const FLIGHT_MS = 9000;
const SPARKS = 26;
/** Each gift: how far it drifts (in team widths) and how long it falls. */
const GIFTS = [[-0.3, 1500], [0.55, 1750], [0.1, 1950]] as const;
const PAPERS = [['#2f8f52', '#ffd98a'], ['#c9303c', '#fff3d6'], ['#8a4bd0', '#ffe9b0']] as const;

/** The transform that puts the team at `p` of the lane, its nose along the way it goes. */
function pose(lane: Lane, p: number): string {
  const [x, y] = lane.at(p);
  const [x0, y0] = lane.at(p - 0.01);
  const [x1, y1] = lane.at(p + 0.01);
  return `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${Math.atan2(y1 - y0, x1 - x0).toFixed(4)}rad)`;
}

/** Santa in a layer of the page. All he adds is inside it: gifts still falling go with the layer. */
export class Santa {
  private el: HTMLElement | null = null;
  private lane: Lane | null = null;
  private flight: Animation | null = null;

  constructor(private readonly layer: HTMLElement) {}

  /** One crossing of the lane. */
  fly(lane: Lane) {
    const speed = (lane.at(1)[0] - lane.at(0)[0]) / (FLIGHT_MS / 1000);
    const el = this.team(lane);
    // the gold dust hangs in the air, so beside the sleigh it runs backwards at the speed of the flight
    let dust = '';
    for (let i = 0; i < SPARKS; i++) {
      const life = 1.1 + Math.random() * 0.8;
      const size = 1.2 + Math.random() * 1.8;
      dust += `<i style="--dx:${-Math.round(speed * life)}px;--dy:${Math.round(8 + Math.random() * 22)}px;top:${Math.round(Math.random() * 9)}px;width:${size}px;height:${size}px;animation-duration:${life}s;animation-delay:${-Math.random() * life}s"></i>`;
    }
    el.insertAdjacentHTML('afterbegin', `<div class="x-dust">${dust}</div>`);
    const steps = Array.from({ length: 49 }, (_, i) => ({ transform: pose(lane, i / 48) }));
    this.flight = el.animate(steps, { duration: FLIGHT_MS, fill: 'both' });
    this.flight.onfinish = () => this.land();
  }

  /** Standing still at `p` of the lane (reduced motion). */
  park(lane: Lane, p: number) {
    const el = this.team(lane);
    el.classList.add('still');
    el.style.transform = pose(lane, p);
  }

  /** A tap at this point of the page lands on him (a little around him counts: he is small and he moves). */
  hit(x: number, y: number): boolean {
    const r = this.el?.getBoundingClientRect();
    return !!r && x > r.left - 14 && x < r.right + 14 && y > r.top - 14 && y < r.bottom + 14;
  }

  /** Three gifts tumble out of the sack. */
  dropGifts() {
    if (!this.lane || !this.flight) return;
    const { w } = this.lane;
    const [x, y] = this.lane.at(Number(this.flight.currentTime ?? 0) / FLIGHT_MS);
    const size = Math.max(15, w * 0.085);
    GIFTS.forEach(([lean, ms], i) => {
      const { el, g } = canvas('x-gift', size, size);
      gift(g, size / 2, size / 2, size, PAPERS[i][0], PAPERS[i][1]);
      this.layer.append(el);
      const fall = Array.from({ length: 13 }, (_, k) => {
        const t = k / 12;
        const gx = x - w * 0.4 + lean * w * t;
        const gy = y - 6 - 26 * Math.sin(t * Math.PI) * (1 - t) + 560 * t * t;
        return { transform: `translate(${gx.toFixed(1)}px, ${gy.toFixed(1)}px) rotate(${(lean * 420 * t).toFixed(1)}deg)`, opacity: t < 0.75 ? 1 : (1 - t) * 4 };
      });
      el.animate(fall, { duration: ms, delay: i * 130, fill: 'both' }).onfinish = () => el.remove();
    });
  }

  land() {
    this.flight?.cancel();
    this.el?.remove();
    this.flight = this.el = this.lane = null;
  }

  /** The team's element, its middle on the layer's corner until it is placed. */
  private team(lane: Lane): HTMLElement {
    this.land();
    const { w } = lane;
    const h = teamHeight(w);
    const el = document.createElement('div');
    el.className = 'x-santa';
    el.style.cssText = `width:${w}px;height:${h}px;margin:${-h / 2}px 0 0 ${-w / 2}px`;
    const team = document.createElement('div');
    team.className = 'x-team';
    team.append(teamSheet(w, h));
    el.append(team);
    this.layer.append(el);
    this.el = el;
    this.lane = lane;
    return el;
  }
}
