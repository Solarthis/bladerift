/** Falling snow for a menu screen: soft dots on one canvas, drawn 30 times a second at half size (they are blurs anyway). */
interface Flake {
  x: number;
  y: number;
  /** Depth 0..1: a near flake is larger, brighter and faster. */
  z: number;
  phase: number;
}

const FRAME_MS = 30;
const SCALE = 0.5;

export interface Snowfall {
  el: HTMLCanvasElement;
  /** Fits the canvas to its screen (css px) and scatters `n` flakes over it. */
  fit(w: number, h: number, n: number): void;
  stop(): void;
}

/** One soft flake, drawn once and stamped at every size. */
function flakeStamp(): HTMLCanvasElement {
  const el = document.createElement('canvas');
  el.width = el.height = 16;
  const g = el.getContext('2d')!;
  const soft = g.createRadialGradient(8, 8, 0, 8, 8, 8);
  soft.addColorStop(0, 'rgba(240, 246, 255, 1)');
  soft.addColorStop(0.45, 'rgba(228, 238, 255, 0.75)');
  soft.addColorStop(1, 'rgba(220, 232, 255, 0)');
  g.fillStyle = soft;
  g.fillRect(0, 0, 16, 16);
  return el;
}

export function snowfall(): Snowfall {
  const el = document.createElement('canvas');
  el.className = 'x-snow';
  el.setAttribute('aria-hidden', 'true');
  const g = el.getContext('2d')!;
  const stamp = flakeStamp();
  let flakes: Flake[] = [];
  let w = 0;
  let h = 0;
  let t = 0;
  let last = performance.now();
  let raf = 0;

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    if (now - last < FRAME_MS) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    t += dt;
    const wind = 10 * Math.sin(t * 0.35) + 5 * Math.sin(t * 0.83 + 1);
    g.clearRect(0, 0, w, h);
    for (const f of flakes) {
      f.y += (18 + 46 * f.z) * dt;
      f.x += (wind * f.z + 9 * Math.sin(t * 0.9 + f.phase)) * dt;
      if (f.y > h + 8) {
        f.y = -8;
        f.x = Math.random() * w;
      }
      if (f.x < -8) f.x += w + 16;
      else if (f.x > w + 8) f.x -= w + 16;
      const s = 2.5 + 7 * f.z * f.z;
      g.globalAlpha = 0.5 + 0.45 * f.z;
      g.drawImage(stamp, f.x - s / 2, f.y - s / 2, s, s);
    }
  };
  raf = requestAnimationFrame(tick);

  return {
    el,
    fit(nw, nh, n) {
      w = nw;
      h = nh;
      el.width = Math.ceil(w * SCALE);
      el.height = Math.ceil(h * SCALE);
      g.scale(SCALE, SCALE);
      flakes = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, z: 0.35 + Math.random() ** 2 * 0.65, phase: Math.random() * 6.28 }));
    },
    stop() {
      cancelAnimationFrame(raf);
      el.remove();
    },
  };
}
