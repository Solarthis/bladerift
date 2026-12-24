/**
 * The title screen's face-off: the player's own hero and a rival stand on either side of the menu, breathing in their
 * stance and now and then throwing a combo or their Rift Art at each other, drawn from the same sprite atlases the match
 * uses. Every few bouts another rival steps in, one already on the device (a title left open downloads nothing). Stops by
 * itself when its canvases leave the page.
 */
import { HERO_COUNT } from '@bladerift/shared';
import { heroAtlas, heroesOnDevice, type HeroAtlas } from '../render/atlasStore';

type Atlas = HeroAtlas;

const atlas = heroAtlas;

const MOVES = ['combo0', 'combo1', 'combo2', 'heavy', 'art', 'taunt'];

interface Side {
  cv: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  a: Atlas | null;
  anim: string;
  start: number;
  /** 0..1: fades in a new hero. */
  fade: number;
  /** What the canvas shows: it is painted again only for another drawing. */
  shown: string;
}

export function startTitleShowcase(left: HTMLCanvasElement, right: HTMLCanvasElement, own: number) {
  const sides: Side[] = [left, right].map((cv) => ({ cv, g: cv.getContext('2d')!, a: null, anim: 'idle', start: 0, fade: 0, shown: '' }));
  let rival = -1;
  let bouts = 0;
  let nextMove = performance.now() + 2200;
  let turn = 0;

  const enter = (s: Side, a: Atlas | null) => {
    s.a = a;
    s.anim = 'idle';
    s.start = performance.now();
    s.fade = 0;
    s.shown = '';
  };

  /** A rival at random among those on the device; on a first visit there is none, and one downloads. */
  const pick = async () => {
    const near = (await heroesOnDevice()).filter((h) => h !== own && h !== rival);
    if (!near.length && rival >= 0) return;
    rival = near.length ? near[Math.floor(Math.random() * near.length)] : (own + 1 + Math.floor(Math.random() * (HERO_COUNT - 1))) % HERO_COUNT;
    enter(sides[1], await atlas(rival));
  };

  const size = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    for (const s of sides) {
      const w = Math.round((s.cv.clientWidth || 200) * dpr);
      const h = Math.round((s.cv.clientHeight || 300) * dpr);
      if (s.cv.width !== w || s.cv.height !== h) {
        s.cv.width = w;
        s.cv.height = h;
        s.shown = '';
      }
    }
  };

  const draw = (s: Side, now: number, mirror: boolean) => {
    const { g, cv, a } = s;
    if (!a) return;
    const A = a.meta.anims;
    let def = A[s.anim] ?? A.idle;
    const fps = def.fps ?? (def.attack ? 9 : 7);
    let i = Math.floor(((now - s.start) / 1000) * fps);
    if (s.anim !== 'idle' && i >= def.frames.length + 2) {
      s.anim = 'idle';
      s.start = now;
      def = A.idle;
      i = 0;
    }
    const name = s.anim === 'idle' ? def.frames[i % def.frames.length] : def.frames[Math.min(i, def.frames.length - 1)];
    const f = a.meta.frames[name];
    if (!f) return;
    s.fade = Math.min(1, s.fade + 0.04);
    const shown = `${f.x},${f.y},${s.fade}`;
    if (shown === s.shown) return;
    s.shown = shown;
    // every hero at the roster's shared scale: a hulking beast stands taller than a slight assassin
    const k = (cv.height * 0.62) / (a.meta.base ?? a.meta.native);
    g.clearRect(0, 0, cv.width, cv.height);
    g.save();
    g.globalAlpha = s.fade;
    g.imageSmoothingEnabled = true;
    if (mirror) {
      g.translate(cv.width, 0);
      g.scale(-1, 1);
    }
    // feet on the bottom, the body a third of the way in from the outer edge (weapons reach toward the centre)
    const x = cv.width * 0.34 - f.ax * k;
    const y = cv.height * 0.97 - f.ay * k;
    g.drawImage(a.img, f.x, f.y, f.w, f.h, x, y, f.w * k, f.h * k);
    g.restore();
  };

  const tick = (now: number) => {
    if (!left.isConnected) return;
    size();
    if (now > nextMove && sides.every((s) => s.a)) {
      // one side attacks, the other answers a beat later now and then
      const s = sides[turn % 2];
      const move = MOVES[Math.floor(Math.random() * MOVES.length)];
      if (s.a!.meta.anims[move]) {
        s.anim = move;
        s.start = now;
      }
      turn++;
      bouts++;
      nextMove = now + 1600 + Math.random() * 1400;
      if (bouts % 7 === 0) {
        nextMove = now + 2600;
        setTimeout(() => void pick(), 1200);
      }
    }
    draw(sides[0], now, false);
    draw(sides[1], now, true);
    requestAnimationFrame(tick);
  };
  // (one after the other: on a slow line your own hero is the one a match needs first)
  void atlas(own).then((a) => {
    enter(sides[0], a);
    if (left.isConnected) void pick();
  });
  requestAnimationFrame(tick);
}
